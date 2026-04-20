import Task from '../models/Task.js';
import Staff from '../models/Staff.js';
import Department from '../models/Department.js';

// ✅ Admin: Assign task
export const assignTask = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(403).json({
        success: false,
        message: 'Admin access required',
      });
    }

    const { title, description, assignedTo, dueDate } = req.body;

    const targetStaff = await Staff.findById(assignedTo).populate(
      'department',
      'name',
    );

    if (!targetStaff) {
      return res.status(404).json({
        success: false,
        message: 'Staff not found',
      });
    }

    const task = await Task.create({
      title,
      description,
      assignedTo,
      assignedBy: 'Admin',
      department: targetStaff.department._id,
      dueDate,
    });

    const populatedTask = await Task.findById(task._id)
      .populate({
        path: 'assignedTo',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .populate({
        path: 'department',
        select: 'name',
      });

    return res.status(201).json({
      success: true,
      message: 'Task assigned successfully',
      task: populatedTask,
    });
  } catch (error) {
    console.error('❌ Assign task error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

// ✅ Admin: View all tasks (filter optional)
export const viewTasks = async (req, res) => {
  try {
    let filter = {};

    // ================= ADMIN =================
    if (req.admin) {
      const { status, staffId, department } = req.query;
      if (status) filter.status = status;
      if (staffId) filter.assignedTo = staffId;
      if (department) filter.department = department;
    }

    // ================= TEAM LEAD =================
    if (req.staff && req.staff.role === 'manager') {
      const department = await Department.findOne({
        teamLead: req.staff.id,
      });

      if (!department) {
        return res.status(403).json({
          success: false,
          message: 'You are not assigned as a team lead',
        });
      }

      filter.department = department._id;
    }

    const tasks = await Task.find(filter)
      .populate({
        path: 'assignedTo',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: tasks.length,
      tasks,
    });
  } catch (error) {
    console.error('❌ View tasks error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

// ✅ Admin: Update task
export const updateTask = async (req, res) => {
  try {
    const { id } = req.params;
    const updatedData = req.body;

    const task = await Task.findByIdAndUpdate(id, updatedData, {
      new: true,
      runValidators: true,
    });
    if (!task)
      return res
        .status(404)
        .json({ success: false, message: 'Task not found' });

    return res
      .status(200)
      .json({ success: true, message: 'Task updated', task });
  } catch (error) {
    console.error('❌ Update task error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Admin: Delete task
export const deleteTask = async (req, res) => {
  try {
    const { id } = req.params;
    const task = await Task.findByIdAndDelete(id);
    if (!task)
      return res
        .status(404)
        .json({ success: false, message: 'Task not found' });

    return res.status(200).json({ success: true, message: 'Task deleted' });
  } catch (error) {
    console.error('❌ Delete task error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Staff: View assigned tasks
export const viewMyTasks = async (req, res) => {
  try {
    const staffId = req.staff.id;

    const tasks = await Task.find({ assignedTo: staffId })
      .populate({
        path: 'assignedBy',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ createdAt: -1 })
      .lean();

    const formattedTasks = tasks.map((task) => ({
      ...task,
      assignedBy: {
        _id: task.assignedBy?._id,
        name: task.assignedBy?.name || 'System Admin',
        email: task.assignedBy?.email || '',
        department: task.assignedBy?.department?.name || 'No Department',
      },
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

// ✅ Staff: Update task status or add comment
export const updateTaskStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, comment } = req.body;
    const staffId = req.staff._id || req.staff.id;

    const task = await Task.findById(id);
    if (!task)
      return res
        .status(404)
        .json({ success: false, message: 'Task not found' });

    // Security check: Only the assigned staff can update
    if (task.assignedTo.toString() !== staffId.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to update this task',
      });
    }

    if (status) {
      if (['pending', 'in-progress', 'completed'].includes(status)) {
        task.status = status;
      } else {
        return res
          .status(400)
          .json({ success: false, message: 'Invalid status value' });
      }
    }

    if (comment) {
      task.comments.push({ text: comment, author: staffId });
    }

    await task.save();
    return res
      .status(200)
      .json({ success: true, message: 'Task updated', task });
  } catch (error) {
    console.error('❌ Update task status error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};
