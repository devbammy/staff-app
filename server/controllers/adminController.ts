import type { RequestHandler, Response } from 'express';
import { respondWithError } from '../lib/errors.js';
import {
  applyPage,
  containsRegex,
  optionalPagination,
  parseSort,
  withMeta,
} from '../lib/pagination.js';
import { recordAudit } from '../services/auditService.js';
import { departmentLedBy, setStaffDepartment } from '../services/departmentService.js';
import {
  applyEmploymentEvent,
  assertValidManager,
  initialStage,
  recordHire,
} from '../services/employmentService.js';
import Staff, { type AdminRole, toPublicStaff } from '../models/Staff.js';
import Department from '../models/Department.js';
import Task from '../models/Task.js';
import Announcement from '../models/Announcement.js';

const handleRuleError = (res: Response, error: unknown, label: string) =>
  respondWithError(res, error, label, 'A staff member with that email already exists');

// Register new user (Admin only). Body validated by createStaffSchema [SEC-10]
export const registerStaff: RequestHandler = async (req, res) => {
  const { department, ...fields } = req.body;

  try {
    const userExists = await Staff.exists({ email: fields.email });
    if (userExists) {
      return res.status(400).json({ success: false, message: 'Staff already exists' });
    }

    if (department && !(await Department.exists({ _id: department }))) {
      return res.status(400).json({ success: false, message: 'Department not found' });
    }

    await assertValidManager(null, fields.manager);

    // The admin chose this password: the person must replace it on first sign-in
    const staff = await Staff.create({
      ...fields,
      employmentStage: initialStage(fields.probationEndDate),
      mustChangePassword: true,
    });

    // Keep Department.members in sync [BUG-17]
    if (department) await setStaffDepartment(staff._id, department);
    staff.department = department ?? null;
    await recordHire(req, staff);

    await recordAudit(req, {
      action: 'staff.create',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      after: { ...staff.toObject(), department: department ?? null },
    });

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
export const getAllStaff: RequestHandler = async (req, res) => {
  try {
    const filter: Record<string, unknown> = { role: { $ne: 'admin' } };
    const { status } = req.query;
    if (status === 'terminated') filter.status = 'terminated';
    else if (status !== 'all') filter.status = { $ne: 'terminated' };

    // Optional filters for the new UI: ?q= (name/email), ?department=, ?role=
    const { q, department, role } = req.query;
    if (typeof q === 'string' && q.trim()) {
      const rx = containsRegex(q.trim());
      filter.$or = [{ name: rx }, { email: rx }, { staffNumber: rx }];
    }
    if (typeof department === 'string' && department) filter.department = department;
    if (typeof role === 'string' && ['staff', 'manager', 'siwes'].includes(role)) {
      filter.role = role;
    }

    const pagination = optionalPagination(req.query as Record<string, unknown>);
    const sort = parseSort(req.query.sort, ['name', 'createdAt', 'salary', 'email'], {
      createdAt: -1,
    });
    const { items: staff, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Staff.find(filter)
            .select('-password')
            .populate('department', 'name')
            .sort(sort),
          pagination,
        ),
      () => Staff.countDocuments(filter),
    );

    res.status(200).json({
      success: true,
      count: meta?.total ?? staff.length,
      staff,
      ...(meta && { meta }),
    });
  } catch (error) {
    respondWithError(res, error, 'Get all staff');
  }
};

// get single staff member

export const getStaffById: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.params.id)
      .select('-password')
      .populate('department', 'name')
      .populate('manager', 'name jobTitle');

    if (!staff) {
      return res.status(404).json({ message: 'Staff not found!' });
    }

    res.status(200).json(staff);
  } catch (error) {
    respondWithError(res, error, 'Get staff by id');
  }
};

// update staff details

// Body whitelisted by updateStaffSchema [SEC-10]. Department and role changes
// keep departments consistent [BUG-17].
export const updateStaff: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const { department, ...fields } = req.body;

    const staff = await Staff.findById(id);
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff not found!' });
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
      return res.status(400).json({ success: false, message: 'Department not found' });
    }
    if (fields.manager !== undefined) await assertValidManager(staff._id, fields.manager);
    // With a salary structure, salary is its total: change it there or with a
    // dated salary change, so the parts and the total can't drift [3.4]
    if (fields.salary !== undefined && staff.pay && fields.salary !== staff.salary) {
      return res.status(400).json({
        success: false,
        message:
          'This person has a salary structure. Change it under Pay, or record a salary change.',
      });
    }

    const before = { ...staff.toObject(), department: staff.department ?? null };

    // save() runs the password-hashing hook
    staff.set(fields);
    // An admin-set password is temporary: force a change at next sign-in
    if (fields.password) staff.mustChangePassword = true;
    await staff.save();

    if (departmentChanging) await setStaffDepartment(staff._id, department);

    await recordAudit(req, {
      action: 'staff.update',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      before,
      after: {
        ...staff.toObject(),
        department: departmentChanging ? (department ?? null) : before.department,
      },
    });

    const updated = await Staff.findById(id).populate('department', 'name');
    res.status(200).json({
      success: true,
      message: 'Staff updated successfully',
      staff: updated ? toPublicStaff(updated) : null, // never return the password hash
    });
  } catch (error) {
    handleRuleError(res, error, 'Update staff error');
  }
};

// "Delete" records an exit instead: HR records are kept and the person loses
// access [BUG-16]. Same rules as an 'exited' employment event [3.1].
export const deleteStaff: RequestHandler = async (req, res) => {
  try {
    await applyEmploymentEvent(req, String(req.params.id), {
      type: 'exited',
      exitReason: 'other',
    });
    res.status(200).json({
      success: true,
      message: 'Staff deactivated. Their records are kept.',
    });
  } catch (error) {
    handleRuleError(res, error, 'Deactivate staff error');
  }
};

// Reinstate a deactivated staff member (a 'rejoined' employment event)
export const reactivateStaff: RequestHandler = async (req, res) => {
  try {
    await applyEmploymentEvent(req, String(req.params.id), { type: 'rejoined' });
    res.status(200).json({ success: true, message: 'Staff reactivated' });
  } catch (error) {
    handleRuleError(res, error, 'Reactivate staff error');
  }
};

// Recommendation Logic
export const getDepartmentRecommendations: RequestHandler = async (req, res) => {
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
        // Announcements this department received [3.7]
        Announcement.find({ recipients: { $in: memberIds }, status: 'published' }).select(
          'recipients reads',
        ),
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
          : completed.reduce(
              (sum, t) => sum + (t.updatedAt.getTime() - t.createdAt.getTime()),
              0,
            ) /
            completed.length /
            (1000 * 60 * 60);

      const avgReadRate =
        notifications.length === 0
          ? 0
          : notifications.reduce((sum, n) => {
              // Of this department's members who got it, how many read it
              const members = new Set(memberIds.map(String));
              const got = n.recipients.filter((r) => members.has(String(r))).length;
              const read = n.reads.filter((r) => members.has(String(r.staff))).length;
              return sum + (got ? (read / got) * 100 : 0);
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

// Grant or remove admin-panel access (super_admin only, via settings:manage).
// The last super_admin can't be demoted, so the system is never locked out.
export const setAdminRole: RequestHandler = async (req, res) => {
  try {
    const { adminRole } = req.body as { adminRole: AdminRole | null };
    const staff = await Staff.findById(String(req.params.id));
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff not found' });
    }
    if (staff.status === 'terminated') {
      return res
        .status(400)
        .json({ success: false, message: 'Reactivate this account first' });
    }
    if (staff.adminRole === 'super_admin' && adminRole !== 'super_admin') {
      const others = await Staff.countDocuments({
        adminRole: 'super_admin',
        _id: { $ne: staff._id },
        status: { $ne: 'terminated' },
      });
      if (others === 0) {
        return res.status(400).json({
          success: false,
          message: 'This is the only super admin. Make someone else super admin first.',
        });
      }
    }

    const previousRole = staff.adminRole ?? null;
    staff.adminRole = adminRole;
    await staff.save();
    await recordAudit(req, {
      action: 'staff.admin_role',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      before: { adminRole: previousRole },
      after: { adminRole },
    });
    res.status(200).json({
      success: true,
      message: adminRole ? `Admin role set to ${adminRole}` : 'Admin access removed',
      staff: toPublicStaff(staff),
    });
  } catch (error) {
    respondWithError(res, error, 'Set admin role');
  }
};
