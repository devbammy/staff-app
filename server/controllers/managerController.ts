import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
import type { PopulatedPerson } from '../types/common.js';
import Department from '../models/Department.js';
import Task from '../models/Task.js';
import Announcement from '../models/Announcement.js';
import Attendance from '../models/Attendance.js';
import type { Types } from 'mongoose';
import { parseWorkDate, workDateBounds, workDateOf } from '../lib/time.js';

export const assignTaskByTeamLead: RequestHandler = async (req, res) => {
  try {
    const teamLeadId = req.staff!.id;
    const { title, description, assignedTo, dueDate } = req.body;

    const department = await Department.findOne({ teamLead: teamLeadId });

    if (!department) {
      return res.status(403).json({
        success: false,
        message: 'You are not assigned as a team lead',
      });
    }

    // Ensure staff belongs to department
    if (!department.members.some((m) => m.equals(assignedTo))) {
      return res.status(403).json({
        success: false,
        message: 'Cannot assign task outside your department',
      });
    }

    const task = await Task.create({
      title,
      description,
      assignedTo,
      assignedBy: 'Manager',
      assignedById: teamLeadId, // [BUG-07]
      department: department._id,
      dueDate,
    });

    res.status(201).json({
      success: true,
      message: 'Task assigned successfully',
      task,
    });
  } catch (error) {
    console.error('❌ Team Lead Assign Task:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const getTeamLeadTasks: RequestHandler = async (req, res) => {
  try {
    const teamLeadId = req.staff!.id;

    const department = await Department.findOne({
      teamLead: teamLeadId,
    }).populate('members', '_id');
    const memberIds = department?.members.map((m) => m._id) || [];

    const tasks = await Task.find({ assignedTo: { $in: memberIds } })
      .populate<{ assignedTo: PopulatedPerson | null }>({
        path: 'assignedTo',
        select: 'name email department',
        populate: { path: 'department', select: 'name' },
      })
      .sort({ createdAt: -1 })
      .lean();

    const formattedTasks = tasks.map((task) => ({
      ...task,
      assignedTo: {
        _id: task.assignedTo?._id,
        name: task.assignedTo?.name || 'Unknown',
        email: task.assignedTo?.email || '',
        department: task.assignedTo?.department?.name || 'No Department',
      },
    }));

    res.status(200).json({ success: true, tasks: formattedTasks });
  } catch (error) {
    console.error('❌ Team Lead View Tasks:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const updateTaskByTeamLead: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const teamLeadId = req.staff!.id;

    const task = await Task.findById(id);

    if (!task) return res.status(404).json({ success: false, message: 'Task not found' });

    // A team lead may edit any task in the department they lead. The old check
    // compared the role string 'Manager' to an id and always failed. [BUG-07]
    const department = await Department.findOne({ teamLead: teamLeadId });
    if (!department || !task.department?.equals(department._id)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to modify this task',
      });
    }

    // Body is whitelisted by updateTaskSchema [SEC-10]
    const { assignedTo, ...fields } = req.body;
    if (assignedTo) {
      if (!department.members.some((m) => m.equals(assignedTo))) {
        return res.status(403).json({
          success: false,
          message: 'Cannot assign task outside your department',
        });
      }
      task.assignedTo = assignedTo;
    }
    task.set(fields);
    await task.save();

    res.status(200).json({
      success: true,
      message: 'Task updated',
      task,
    });
  } catch (error) {
    console.error('❌ Team Lead Update Task:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const getTeamLeadDashboard: RequestHandler = async (req, res) => {
  try {
    const teamLeadId = req.staff!.id;

    const department = await Department.findOne({ teamLead: teamLeadId })
      .populate('members', '_id name')
      .lean();

    if (!department) {
      return res.status(403).json({
        success: false,
        message: 'You are not assigned as a team lead',
      });
    }

    const memberIds = department.members.map((m) => m._id);

    /* ---------- TASK METRICS ---------- */
    const tasks = await Task.find({
      assignedTo: { $in: memberIds },
      department: department._id,
    });

    const taskStats = {
      total: tasks.length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      inProgress: tasks.filter((t) => t.status === 'in-progress').length,
      completed: tasks.filter((t) => t.status === 'completed').length,
    };

    /* ---------- NOTIFICATION READ RATE ---------- */
    // Team announcements this lead posted [3.7]
    const notifications = await Announcement.find({
      recipients: { $in: memberIds },
      'sender.id': teamLeadId,
      status: 'published',
    }).select('recipients reads');

    const totalRecipients = notifications.reduce(
      (sum, n) => sum + n.recipients.length,
      0,
    );

    const totalReads = notifications.reduce((sum, n) => sum + n.reads.length, 0);

    const readRate =
      totalRecipients === 0 ? 0 : Math.round((totalReads / totalRecipients) * 100);

    return res.status(200).json({
      success: true,
      data: {
        department: {
          id: department._id,
          name: department.name,
          membersCount: memberIds.length,
        },
        taskStats,
        notificationStats: {
          totalSent: notifications.length,
          readRate,
        },
      },
    });
  } catch (error) {
    console.error('❌ Team Lead Dashboard Error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * GET /api/manager/team-attendance?date=YYYY-MM-DD (default today, Lagos)
 * Today's attendance for the team lead's own department only.
 */
export const getTeamAttendance: RequestHandler = async (req, res) => {
  try {
    const department = await Department.findOne({ teamLead: req.staff!.id }).populate<{
      members: Array<{ _id: Types.ObjectId; name: string; email: string; role: string }>;
    }>('members', 'name email role');
    if (!department) {
      return res
        .status(403)
        .json({ success: false, message: 'You are not assigned as a team lead' });
    }

    const day =
      typeof req.query.date === 'string' && parseWorkDate(req.query.date)
        ? parseWorkDate(req.query.date)!
        : workDateOf(new Date());
    const { start, end } = workDateBounds(day);
    const records = await Attendance.find({
      staff: { $in: department.members.map((m) => m._id) },
      date: { $gte: start, $lte: end },
    })
      .select('staff status clockInTime clockOutTime')
      .lean();
    const byStaff = new Map(records.map((r) => [String(r.staff), r]));

    res.status(200).json({
      success: true,
      date: day.toISOString().slice(0, 10),
      department: { id: department._id, name: department.name },
      members: department.members.map((m) => {
        const r = byStaff.get(String(m._id));
        return {
          _id: m._id,
          name: m.name,
          email: m.email,
          status: r?.status ?? 'none',
          clockInTime: r?.clockInTime ?? null,
          clockOutTime: r?.clockOutTime ?? null,
        };
      }),
    });
  } catch (error) {
    respondWithError(res, error, 'Team attendance');
  }
};

export const getDepartmentMembers: RequestHandler = async (req, res) => {
  try {
    const teamLeadId = req.staff!.id;

    // 1. Find the department where this user is the lead
    const department = await Department.findOne({
      teamLead: teamLeadId,
    }).populate({
      path: 'members',
      select: 'name email', // Only get necessary fields
    });

    if (!department) {
      return res.status(404).json({
        success: false,
        message: 'No department found for this Team Lead',
      });
    }

    // 2. Return the populated members array
    res.status(200).json({
      success: true,
      members: department.members,
    });
  } catch (error) {
    console.error('❌ Get Dept Members:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Team notices moved to /api/announcements (team leads post to their department) [3.7]
