import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import Staff from '../models/Staff.js';
import Department from '../models/Department.js';
import Task from '../models/Task.js';
import Notification from '../models/Notification.js';

export const adminLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required',
      });
    }

    if (
      email === process.env.ADMIN_EMAIL &&
      password === process.env.ADMIN_PASSWORD
    ) {
      const adminToken = jwt.sign(
        { role: 'admin', email },
        process.env.JWT_SECRET,
        { expiresIn: '1d' },
      );

      // Optionally set cookie
      res.cookie('adminToken', adminToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        maxAge: 1 * 24 * 60 * 60 * 1000, // 7 days
      });

      return res.status(200).json({
        role: 'admin',
        success: true,
        message: 'Welcome, Admin!',
        adminToken,
      });
    } else {
      return res.status(401).json({
        success: false,
        message: 'Invalid admin credentials!',
      });
    }
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Register new user (Admin only)
export const registerStaff = async (req, res) => {
  const { name, email, password, role, department, salary, phone, gender } =
    req.body;

  try {
    const userExists = await Staff.findOne({ email });
    if (userExists) {
      return res.status(400).json({ message: 'Staff already exists' });
    }

    const staff = await Staff.create({
      name,
      email,
      password,
      role,
      department,
      salary,
      phone,
      gender,
    });

    res.status(201).json({
      _id: staff._id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      message: 'Staff registered successfully',
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
    console.log(error);
  }
};

// Get all staff members
export const getAllStaff = async (req, res) => {
  try {
    const staff = await Staff.find({ role: { $ne: 'admin' } })
      .select('-password')
      .populate('department', 'name');

    res.status(200).json({
      success: true,
      count: staff.length,
      staff,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// get single staff member

export const getStaffById = async (req, res) => {
  try {
    const staff = await Staff.findById(req.params.id).select('-password');

    if (!staff) {
      return res.status(404).json({ message: 'Staff not found!' });
    }

    res.status(200).json(staff);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// update staff details

export const updateStaff = async (req, res) => {
  try {
    const { id } = req.params;
    let updatedData = {};

    // ✅ If staffData exists (JSON string from form-data)
    if (req.body.staffData) {
      try {
        updatedData = JSON.parse(req.body.staffData);
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: 'Invalid JSON format in staffData',
        });
      }
    } else {
      // ✅ Otherwise, just take body directly
      updatedData = req.body;
    }

    // ✅ Hash password if provided
    if (updatedData.password) {
      const salt = await bcrypt.genSalt(10);
      updatedData.password = await bcrypt.hash(updatedData.password, salt);
    }

    // ✅ Update staff in DB
    const updatedStaff = await Staff.findByIdAndUpdate(
      id,
      { $set: updatedData },
      { new: true, runValidators: true },
    );

    if (!updatedStaff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found!' });
    }

    res.status(200).json({
      success: true,
      message: 'Staff updated successfully',
      staff: updatedStaff,
    });
  } catch (error) {
    console.error('❌ Update Staff Error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// delete a staff member
export const deleteStaff = async (req, res) => {
  try {
    const { id } = req.params;

    const staff = await Staff.findByIdAndDelete(id);

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: 'Staff not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Staff deleted successfully',
    });
  } catch (error) {
    console.error('❌ Delete Staff Error:', error.message);
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

// Recommendation Logic
export const getDepartmentRecommendations = async (req, res) => {
  try {
    const departments = await Department.find().populate('members', '_id');

    const results = [];

    for (const dept of departments) {
      const memberIds = dept.members.map((m) => m._id);

      // 🚫 No members in department
      if (memberIds.length === 0) {
        results.push({
          department: dept.name,
          members: 0,
          stats: {
            tasks: 0,
            completed: 0,
            pending: 0,
            avgCompletionTimeHours: 0,
            avgNotificationReadRate: 0,
            taskPerMember: 0,
          },
          recommendations: ['No members in this department yet.'],
          status: 'no-data',
        });
        continue;
      }

      const [tasks, notifications] = await Promise.all([
        Task.find({ assignedTo: { $in: memberIds } }),
        Notification.find({ department: dept._id }),
      ]);

      // 🆕 Members exist but no task activity
      if (tasks.length === 0) {
        results.push({
          department: dept.name,
          members: memberIds.length,
          stats: {
            tasks: 0,
            completed: 0,
            pending: 0,
            avgCompletionTimeHours: 0,
            avgNotificationReadRate: 0,
            taskPerMember: 0,
          },
          recommendations: [
            'No task activity yet. Assign tasks to begin performance tracking.',
          ],
          status: 'no-data',
        });
        continue;
      }

      const completed = tasks.filter((t) => t.status === 'completed');
      const pending = tasks.filter((t) => t.status !== 'completed');

      const avgCompletionTimeHours =
        completed.length === 0
          ? 0
          : completed.reduce((sum, t) => sum + (t.updatedAt - t.createdAt), 0) /
            completed.length /
            (1000 * 60 * 60);

      const avgReadRate =
        notifications.length === 0
          ? 0
          : notifications.reduce((sum, n) => {
              const rate = n.recipients.length
                ? (n.readBy.length / n.recipients.length) * 100
                : 0;
              return sum + rate;
            }, 0) / notifications.length;

      const taskPerMember = tasks.length / memberIds.length;

      const recommendations = [];

      if (pending.length > completed.length) {
        recommendations.push(
          'High number of unfinished tasks. Review task prioritization.',
        );
      }

      if (avgCompletionTimeHours > 72) {
        recommendations.push(
          'Tasks take longer than expected. Review deadlines or team capacity.',
        );
      }

      if (avgReadRate < 60 && notifications.length > 0) {
        recommendations.push(
          'Low notification engagement. Improve communication strategy.',
        );
      }

      if (taskPerMember > 8) {
        recommendations.push(
          'High workload per staff member. Consider redistribution or hiring.',
        );
      }

      const status = recommendations.length > 0 ? 'attention' : 'healthy';

      results.push({
        department: dept.name,
        members: memberIds.length,
        stats: {
          tasks: tasks.length,
          completed: completed.length,
          pending: pending.length,
          avgCompletionTimeHours: Math.round(avgCompletionTimeHours),
          avgNotificationReadRate: Math.round(avgReadRate),
          taskPerMember: Math.round(taskPerMember * 10) / 10,
        },
        recommendations,
        status,
      });
    }

    return res.status(200).json({
      success: true,
      data: results,
    });
  } catch (error) {
    console.error('❌ Recommendation Error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};
