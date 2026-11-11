import jwt from 'jsonwebtoken';
import {
  DepartmentRuleError,
  departmentLedBy,
  setStaffDepartment,
} from '../services/departmentService.js';
import Staff from '../models/Staff.js';
import Department from '../models/Department.js';
import Task from '../models/Task.js';
import Notification from '../models/Notification.js';
import {
  getClearCookieOptions,
  getCookieOptions,
} from '../utils/cookieUtils.js';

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
      typeof email === 'string' &&
      typeof password === 'string' &&
      email === process.env.ADMIN_EMAIL &&
      password === process.env.ADMIN_PASSWORD
    ) {
      const adminToken = jwt.sign(
        { role: 'admin', email },
        process.env.JWT_SECRET,
        { expiresIn: '1d' },
      );

      // Optionally set cookie
      // Optionally set cookie
      res.cookie('adminToken', adminToken, getCookieOptions());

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

const handleRuleError = (res, error, label) => {
  if (error instanceof DepartmentRuleError) {
    return res
      .status(error.status)
      .json({ success: false, message: error.message });
  }
  if (error.code === 11000) {
    return res
      .status(400)
      .json({ success: false, message: 'A staff member with that email already exists' });
  }
  console.error(`❌ ${label}:`, error.message);
  return res.status(500).json({ success: false, message: 'Server error' });
};

const publicStaff = (staff) => {
  const data = staff.toObject();
  delete data.password;
  return data;
};

// Admin logout: the client used to only clear localStorage, leaving the
// adminToken cookie valid for 24h [SEC-08]
export const adminLogout = (req, res) => {
  res.clearCookie('adminToken', getClearCookieOptions());
  res.status(200).json({ success: true, message: 'Logged out successfully' });
};

// Register new user (Admin only). Body validated by createStaffSchema [SEC-10]
export const registerStaff = async (req, res) => {
  const { department, ...fields } = req.body;

  try {
    const userExists = await Staff.exists({ email: fields.email });
    if (userExists) {
      return res
        .status(400)
        .json({ success: false, message: 'Staff already exists' });
    }

    if (department && !(await Department.exists({ _id: department }))) {
      return res
        .status(400)
        .json({ success: false, message: 'Department not found' });
    }

    const staff = await Staff.create(fields);

    // Keep Department.members in sync [BUG-17]
    if (department) await setStaffDepartment(staff._id, department);

    res.status(201).json({
      success: true,
      _id: staff._id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      message: 'Staff registered successfully',
    });
  } catch (error) {
    handleRuleError(res, error, 'Register staff error');
  }
};

// Get staff members. Active only by default; ?status=terminated|all [BUG-16]
export const getAllStaff = async (req, res) => {
  try {
    const filter = { role: { $ne: 'admin' } };
    const { status } = req.query;
    if (status === 'terminated') filter.status = 'terminated';
    else if (status !== 'all') filter.status = { $ne: 'terminated' };

    const staff = await Staff.find(filter)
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

// Body whitelisted by updateStaffSchema [SEC-10]. Department and role changes
// keep departments consistent [BUG-17].
export const updateStaff = async (req, res) => {
  try {
    const { id } = req.params;
    const { department, ...fields } = req.body;

    const staff = await Staff.findById(id);
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found!' });
    }

    const led = await departmentLedBy(staff._id);
    const departmentChanging =
      department !== undefined && String(department) !== String(staff.department);

    if (led && fields.role && fields.role !== 'manager') {
      return res.status(400).json({
        success: false,
        message: `This person leads "${led.name}". Assign a new team lead before changing their role.`,
      });
    }
    if (led && departmentChanging) {
      return res.status(400).json({
        success: false,
        message: `This person leads "${led.name}". Assign a new team lead before moving them.`,
      });
    }
    if (department && !(await Department.exists({ _id: department }))) {
      return res
        .status(400)
        .json({ success: false, message: 'Department not found' });
    }

    // save() runs the password-hashing hook
    staff.set(fields);
    await staff.save();

    if (departmentChanging) await setStaffDepartment(staff._id, department);

    const updated = await Staff.findById(id).populate('department', 'name');
    res.status(200).json({
      success: true,
      message: 'Staff updated successfully',
      staff: publicStaff(updated), // never return the password hash
    });
  } catch (error) {
    handleRuleError(res, error, 'Update staff error');
  }
};

// "Delete" terminates instead: HR records are kept and the person loses
// access [BUG-16]
export const deleteStaff = async (req, res) => {
  try {
    const { id } = req.params;

    const staff = await Staff.findById(id);
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found' });
    }

    if (staff.status === 'terminated') {
      return res
        .status(400)
        .json({ success: false, message: 'Staff is already deactivated' });
    }

    const led = await departmentLedBy(staff._id);
    if (led) {
      return res.status(400).json({
        success: false,
        message: `This person leads "${led.name}". Assign a new team lead first.`,
      });
    }

    staff.status = 'terminated';
    staff.terminatedAt = new Date();
    await staff.save();
    await setStaffDepartment(staff._id, null);

    res.status(200).json({
      success: true,
      message: 'Staff deactivated. Their records are kept.',
    });
  } catch (error) {
    handleRuleError(res, error, 'Deactivate staff error');
  }
};

// Reinstate a deactivated staff member
export const reactivateStaff = async (req, res) => {
  try {
    const staff = await Staff.findById(req.params.id);
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found' });
    }
    staff.status = 'active';
    staff.terminatedAt = undefined;
    await staff.save();
    res.status(200).json({ success: true, message: 'Staff reactivated' });
  } catch (error) {
    handleRuleError(res, error, 'Reactivate staff error');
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
