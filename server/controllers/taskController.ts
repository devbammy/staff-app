import type { RequestHandler } from 'express';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import type { PopulatedPerson } from '../types/common.js';
import Task from '../models/Task.js';
import Staff from '../models/Staff.js';

const populateTask = (taskId: unknown) =>
  Task.findById(taskId)
    .populate({
      path: 'assignedTo',
      select: 'name email department',
      populate: { path: 'department', select: 'name' },
    })
    .populate({ path: 'department', select: 'name' });

// ✅ Admin: Assign task (body validated by createTaskSchema)
export const assignTask: RequestHandler = async (req, res) => {
  try {
    const { title, description, assignedTo, dueDate } = req.body;

    const targetStaff = await Staff.findById(assignedTo).select('department');

    if (!targetStaff) {
      return res.status(404).json({ success: false, message: 'Staff not found' });
    }

    // Tasks belong to a department [BUG-18]
    if (!targetStaff.department) {
      return res.status(400).json({
        success: false,
        message: 'Assign this staff member to a department before giving them tasks',
      });
    }

    const task = await Task.create({
      title,
      description,
      assignedTo,
      assignedBy: 'Admin',
      department: targetStaff.department,
      dueDate,
    });

    const populatedTask = await populateTask(task._id);

    return res.status(201).json({
      success: true,
      message: 'Task assigned successfully',
      task: populatedTask,
    });
  } catch (error) {
    console.error('❌ Assign task error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Admin: View all tasks (filter optional)
export const viewTasks: RequestHandler = async (req, res) => {
  try {
    const filter: Record<string, unknown> = {};
    const { status, staffId, department } = req.query;
    if (status) filter.status = String(status);
    if (staffId) filter.assignedTo = String(staffId);
    if (department) filter.department = String(department);

    const pagination = optionalPagination(req.query as Record<string, unknown>);
    const { items: tasks, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Task.find(filter)
            .populate({
              path: 'assignedTo',
              select: 'name email department',
              populate: { path: 'department', select: 'name' },
            })
            .sort({ createdAt: -1 }),
          pagination,
        ),
      () => Task.countDocuments(filter),
    );

    return res.status(200).json({
      success: true,
      count: meta?.total ?? tasks.length,
      tasks,
      ...(meta && { meta }),
    });
  } catch (error) {
    console.error('❌ View tasks error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Admin: Update task (body whitelisted by updateTaskSchema) [SEC-10]
export const updateTask: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const update = { ...req.body };

    // Reassigning moves the task to the new assignee's department
    if (update.assignedTo) {
      const target = await Staff.findById(update.assignedTo).select('department');
      if (!target) {
        return res.status(404).json({ success: false, message: 'Staff not found' });
      }
      if (!target.department) {
        return res.status(400).json({
          success: false,
          message: 'Assignee has no department',
        });
      }
      update.department = target.department;
    }

    const task = await Task.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true },
    );
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    return res.status(200).json({ success: true, message: 'Task updated', task });
  } catch (error) {
    console.error('❌ Update task error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Admin: Delete task
export const deleteTask: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const task = await Task.findByIdAndDelete(id);
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    return res.status(200).json({ success: true, message: 'Task deleted' });
  } catch (error) {
    console.error('❌ Delete task error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Staff: View assigned tasks
export const viewMyTasks: RequestHandler = async (req, res) => {
  try {
    const tasks = await Task.find({ assignedTo: req.staff!.id })
      // assignedBy is a role string; the person is assignedById [BUG-19]
      .populate<{ assignedById: PopulatedPerson | null }>({
        path: 'assignedById',
        select: 'name',
      })
      .populate({ path: 'department', select: 'name' })
      .sort({ createdAt: -1 })
      .lean();

    const formattedTasks = tasks.map(({ assignedById, ...task }) => ({
      ...task,
      assignedById: assignedById?._id ?? null,
      assignedByName:
        assignedById?.name || (task.assignedBy === 'Admin' ? 'Admin' : 'Team Lead'),
    }));

    return res.status(200).json({
      success: true,
      count: tasks.length,
      tasks: formattedTasks,
    });
  } catch (error) {
    console.error('❌ View my tasks error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Staff: Update task status or add comment (body: staffTaskUpdateSchema)
export const updateTaskStatus: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, comment } = req.body;
    const staffId = req.staff!.id;

    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    // Only the assignee can update
    if (task.assignedTo.toString() !== String(staffId)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to update this task',
      });
    }

    if (status) task.status = status;
    if (comment) task.comments.push({ text: comment, author: staffId });

    await task.save();
    return res.status(200).json({ success: true, message: 'Task updated', task });
  } catch (error) {
    console.error('❌ Update task status error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};
