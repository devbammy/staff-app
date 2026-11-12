import type { Request, RequestHandler } from 'express';
import Leave from '../models/Leave.js';
import LeavePolicy from '../models/LeavePolicy.js';
import Staff from '../models/Staff.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import { hasPermission } from '../lib/permissions.js';
import { parseMonthKey, parseWorkDate, workDateOf } from '../lib/time.js';
import { signedDownloadUrl } from '../lib/storage.js';
import { recordAudit, recordAuditSafe } from '../services/auditService.js';
import { reportsOf } from '../services/attendanceService.js';
import {
  codeFor,
  eligibility,
  getPolicy,
  listPolicies,
} from '../services/leavePolicyService.js';
import {
  adjustBalance,
  balanceFor,
  balancesFor,
  ledgerFor,
} from '../services/leaveBalanceService.js';
import {
  applyForLeave,
  canDecide,
  cancelLeave,
  checkRequest,
  clashesFor,
  decideLeave,
  lineManagerOf,
  recallLeave,
} from '../services/leaveRequestService.js';

const isHr = (req: Request) => hasPermission(req.staff!.adminRole, 'leave:approve');
const currentYear = () => workDateOf(new Date()).getUTCFullYear();
const yearOf = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : currentYear();
};

const decisionMessage = (leave: InstanceType<typeof Leave>) => {
  if (leave.status === 'pending')
    return 'Approved. It now goes to HR for the final decision.';
  let message = `Leave ${leave.status}.`;
  const r = leave.reconciliation;
  if (r?.daysConvertedToLeave || r?.deductionsReversed) {
    message += ` ${r.daysConvertedToLeave} absent day(s) changed to leave and ₦${r.amountReversed.toLocaleString()} in absence penalties reversed.`;
  }
  if (r?.lockedMonths?.length) {
    message += ` Payroll for ${r.lockedMonths.join(', ')} was already generated, so those days were not changed; adjust them manually.`;
  }
  return message;
};

// ===================== staff =====================

// Leave types, with whether the signed-in person can use each
export const getPolicies: RequestHandler = async (req, res) => {
  try {
    const me = await Staff.findById(req.staff!.id)
      .select('gender employmentStage')
      .lean();
    const policies = await listPolicies();
    res.json({
      success: true,
      policies: policies
        .map((p) => ({ ...p, ...(me ? eligibility(p, me) : { ok: false }) }))
        // Types for the other gender aren't shown at all
        .filter((p) => p.gender === 'any' || p.gender === me?.gender),
    });
  } catch (error) {
    respondWithError(res, error, 'Leave policies');
  }
};

export const getMyBalances: RequestHandler = async (req, res) => {
  try {
    res.json({
      success: true,
      balances: await balancesFor(req.staff!.id, yearOf(req.query.year)),
    });
  } catch (error) {
    respondWithError(res, error, 'My leave balances');
  }
};

// GET /leave/preview?leaveType&startDate&endDate: what a request would cost,
// or why it can't be made, plus who else is off. Never 400s for rule
// problems, so the form can show them inline.
export const previewLeave: RequestHandler = async (req, res) => {
  try {
    const start = parseWorkDate(req.query.startDate);
    const end = parseWorkDate(req.query.endDate) ?? start;
    if (!start || !end || typeof req.query.leaveType !== 'string') {
      return res.json({ success: true, ok: false, message: 'Choose a type and dates' });
    }
    const clashes = await clashesFor(req.staff!.id, start, end);
    try {
      const r = await checkRequest(
        req.staff!.id,
        { leaveType: req.query.leaveType, startDate: start, endDate: end },
        { hasAttachment: true },
      );
      res.json({
        success: true,
        ok: true,
        days: r.days,
        countsCalendarDays: r.policy.countCalendarDays,
        needsAttachment: r.needsAttachment,
        balances: r.balances.map((b) => ({ year: b.year, available: b.available })),
        clashes,
      });
    } catch (error) {
      if (error instanceof AppError) {
        return res.json({ success: true, ok: false, message: error.message, clashes });
      }
      throw error;
    }
  } catch (error) {
    respondWithError(res, error, 'Leave preview');
  }
};

// Staff applies for leave (JSON, or multipart with an `attachment` file).
// Identity comes from the session only, never the URL [SEC-03]
export const applyLeave: RequestHandler = async (req, res) => {
  try {
    const leave = await applyForLeave(req, req.body, req.file);
    res.status(201).json({
      success: true,
      message:
        leave.stage === 'manager'
          ? 'Request sent to your team lead'
          : 'Request sent to HR',
      leave,
    });
  } catch (error) {
    respondWithError(res, error, 'Apply leave');
  }
};

export const getMyLeaves: RequestHandler = async (req, res) => {
  try {
    const leaves = await Leave.find({ staff: req.staff!.id })
      .select('-attachment.publicId -attachment.resourceType')
      .sort({ createdAt: -1 })
      .lean();
    res.status(200).json({ success: true, leaves });
  } catch (error) {
    respondWithError(res, error, 'Get my leaves');
  }
};

export const cancelMyLeave: RequestHandler = async (req, res) => {
  try {
    const leave = await cancelLeave(req, String(req.params.id));
    res.json({
      success: true,
      message: leave.cancelledAt ? 'Leave cancelled' : 'Done',
      leave,
    });
  } catch (error) {
    respondWithError(res, error, 'Cancel leave');
  }
};

// Supporting document: the person, their line manager, or HR
export const downloadAttachment: RequestHandler = async (req, res) => {
  try {
    const leave = await Leave.findById(req.params.id).lean();
    if (!leave?.attachment?.publicId)
      throw new AppError('No document on this request', 404);
    const allowed =
      String(leave.staff) === req.staff!.id ||
      isHr(req) ||
      (await lineManagerOf(leave.staff)) === req.staff!.id;
    if (!allowed) throw new AppError('No document on this request', 404);
    await recordAuditSafe(req, {
      action: 'leave.attachment_download',
      entity: { type: 'Leave', id: leave._id, label: leave.leaveType },
    });
    res.json({
      success: true,
      url: signedDownloadUrl({
        publicId: leave.attachment.publicId,
        resourceType: leave.attachment.resourceType ?? 'image',
        format: leave.attachment.format,
      }),
    });
  } catch (error) {
    respondWithError(res, error, 'Leave attachment');
  }
};

// GET /leave/calendar?month=YYYY-MM[&department=]: who's off. Staff see
// their department (without the type of leave, unless it's theirs or they
// manage them); HR sees everyone or one department.
export const leaveCalendar: RequestHandler = async (req, res) => {
  try {
    const month =
      parseMonthKey(req.query.month) ??
      parseMonthKey(workDateOf(new Date()).toISOString().slice(0, 7))!;
    const hr = isHr(req);
    const me = await Staff.findById(req.staff!.id).select('department').lean();
    const department =
      hr && typeof req.query.department === 'string' && req.query.department
        ? req.query.department
        : hr
          ? null
          : (me?.department ?? null);
    if (!hr && !department) return res.json({ success: true, leaves: [] });

    const people = await Staff.find({
      status: { $ne: 'terminated' },
      ...(department ? { department } : {}),
    })
      .select('_id name department')
      .lean();
    const names = new Map(people.map((p) => [String(p._id), p.name]));
    const mine = new Set((await reportsOf(req.staff!.id)).map(String));
    const leaves = await Leave.find({
      staff: { $in: people.map((p) => p._id) },
      status: { $in: ['approved', 'pending'] },
      startDate: { $lte: month.end },
      endDate: { $gte: month.start },
    })
      .select('staff leaveType startDate endDate status')
      .sort({ startDate: 1 })
      .lean();
    res.json({
      success: true,
      leaves: leaves.map((l) => {
        const sid = String(l.staff);
        const seeType = hr || sid === req.staff!.id || mine.has(sid);
        return {
          _id: l._id,
          staff: { _id: sid, name: names.get(sid) ?? '' },
          startDate: l.startDate,
          endDate: l.endDate,
          status: l.status,
          leaveType: seeType ? l.leaveType : null,
        };
      }),
    });
  } catch (error) {
    respondWithError(res, error, 'Leave calendar');
  }
};

// ===================== approvers =====================

// GET /leave/queue: requests waiting for this person. HR sees every pending
// request (and can decide at either step); a team lead sees their reports'
// requests at the team lead step.
export const leaveQueue: RequestHandler = async (req, res) => {
  try {
    const hr = isHr(req);
    if (!hr && req.staff!.role !== 'manager') {
      return res.json({ success: true, leaves: [] });
    }
    const filter: Record<string, unknown> = { status: 'pending' };
    if (!hr) {
      const candidates = await reportsOf(req.staff!.id);
      const mine = [];
      for (const id of candidates) {
        if ((await lineManagerOf(id)) === req.staff!.id) mine.push(id);
      }
      filter.staff = { $in: mine };
      filter.stage = 'manager';
    }
    const leaves = await Leave.find(filter)
      .select('-attachment.publicId -attachment.resourceType')
      .sort({ startDate: 1 })
      .populate({
        path: 'staff',
        select: 'name email department',
        populate: { path: 'department', select: 'name' },
      })
      .limit(200)
      .lean();
    const items = await Promise.all(
      leaves.map(async (l) => {
        const staff = l.staff as unknown as { _id: string };
        const policy = await getPolicy(l.leaveType).catch(() => null);
        const person = await Staff.findById(staff._id)
          .select('startDate createdAt gender employmentStage')
          .lean();
        const balance =
          policy && person && policy.accrual !== 'none'
            ? await balanceFor(person, policy, l.startDate.getUTCFullYear())
            : null;
        return {
          ...l,
          clashes: await clashesFor(staff._id, l.startDate, l.endDate),
          balance: balance
            ? { available: balance.available, balance: balance.balance }
            : null,
          canDecide: await canDecide(req, { staff: staff._id, stage: l.stage }),
        };
      }),
    );
    res.json({ success: true, leaves: items });
  } catch (error) {
    respondWithError(res, error, 'Leave queue');
  }
};

export const decideLeaveHandler: RequestHandler = async (req, res) => {
  try {
    const leave = await decideLeave(
      req,
      String(req.params.id),
      req.body.decision,
      req.body.note,
    );
    res.json({ success: true, message: decisionMessage(leave), leave });
  } catch (error) {
    respondWithError(res, error, 'Decide leave');
  }
};

export const recallLeaveHandler: RequestHandler = async (req, res) => {
  try {
    const leave = await recallLeave(
      req,
      String(req.params.id),
      req.body.returnDate,
      req.body.note,
    );
    res.json({
      success: true,
      message: 'Leave ended early. Unused days are back in their balance.',
      leave,
    });
  } catch (error) {
    respondWithError(res, error, 'Recall leave');
  }
};

// ===================== HR =====================

// Admin views all leave requests (?status=, ?page=&limit=)
export const getAllLeaves: RequestHandler = async (req, res) => {
  try {
    const filter: Record<string, unknown> = {};
    const { status } = req.query;
    if (
      typeof status === 'string' &&
      ['pending', 'approved', 'rejected', 'cancelled'].includes(status)
    ) {
      filter.status = status;
    }
    const pagination = optionalPagination(req.query as Record<string, unknown>);
    const { items: leaves, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Leave.find(filter)
            .select('-attachment.publicId -attachment.resourceType')
            .sort({ createdAt: -1 })
            .populate({
              path: 'staff',
              select: 'name email role department',
              populate: { path: 'department', select: 'name' },
            }),
          pagination,
        ),
      () => Leave.countDocuments(filter),
    );
    res.status(200).json({ success: true, leaves, ...(meta && { meta }) });
  } catch (error) {
    respondWithError(res, error, 'Get all leaves');
  }
};

// Legacy HR decision route (body: { status }); same rules as /decision
export const updateLeaveStatus: RequestHandler = async (req, res) => {
  try {
    const leave = await decideLeave(req, String(req.params.id), req.body.status);
    res.status(200).json({ success: true, message: decisionMessage(leave), leave });
  } catch (error) {
    respondWithError(res, error, 'Update leave status');
  }
};

export const listAllPolicies: RequestHandler = async (_req, res) => {
  try {
    res.json({ success: true, policies: await listPolicies({ includeInactive: true }) });
  } catch (error) {
    respondWithError(res, error, 'List leave policies');
  }
};

export const createPolicy: RequestHandler = async (req, res) => {
  try {
    await listPolicies();
    const code = codeFor(req.body.name);
    if (await LeavePolicy.exists({ code }))
      throw new AppError('There’s already a type with that name');
    const policy = await LeavePolicy.create({ ...req.body, code, sortOrder: 90 });
    await recordAudit(req, {
      action: 'leave_policy.create',
      entity: { type: 'LeavePolicy', id: policy._id, label: policy.name },
      after: req.body,
    });
    res.status(201).json({ success: true, message: 'Leave type added', policy });
  } catch (error) {
    respondWithError(res, error, 'Create leave policy');
  }
};

// The code (stored on requests and the ledger) never changes; the name can.
export const updatePolicy: RequestHandler = async (req, res) => {
  try {
    const policy = await LeavePolicy.findById(req.params.id);
    if (!policy) throw new AppError('Leave type not found', 404);
    const before = policy.toObject();
    policy.set(req.body);
    await policy.save();
    await recordAudit(req, {
      action: 'leave_policy.update',
      entity: { type: 'LeavePolicy', id: policy._id, label: policy.name },
      before,
      after: policy.toObject(),
    });
    res.json({
      success: true,
      message: 'Leave type saved. Balances use the new rules from now on.',
      policy,
    });
  } catch (error) {
    respondWithError(res, error, 'Update leave policy');
  }
};

export const staffBalances: RequestHandler = async (req, res) => {
  try {
    if (!(await Staff.exists({ _id: req.params.staffId })))
      throw new AppError('Staff not found', 404);
    res.json({
      success: true,
      balances: await balancesFor(String(req.params.staffId), yearOf(req.query.year)),
    });
  } catch (error) {
    respondWithError(res, error, 'Staff leave balances');
  }
};

// GET /leave/balances?leaveType=&year=: everyone's balance for one type
export const balancesOverview: RequestHandler = async (req, res) => {
  try {
    const policy = await getPolicy(String(req.query.leaveType ?? 'annual leave'));
    const year = yearOf(req.query.year);
    const people = await Staff.find({
      role: { $ne: 'admin' },
      status: { $ne: 'terminated' },
    })
      .select('name startDate createdAt gender employmentStage department')
      .populate('department', 'name')
      .sort({ name: 1 })
      .lean();
    const rows = [];
    for (const p of people) {
      if (policy.gender !== 'any' && p.gender !== policy.gender) continue;
      const b = await balanceFor(p, policy, year);
      rows.push({
        staff: { _id: p._id, name: p.name, department: p.department },
        credited: b.credited,
        carriedOver: b.carriedOver,
        used: b.used,
        pending: b.pending,
        available: b.available,
        balance: b.balance,
      });
    }
    res.json({ success: true, leaveType: policy.code, name: policy.name, year, rows });
  } catch (error) {
    respondWithError(res, error, 'Leave balances overview');
  }
};

export const ledger: RequestHandler = async (req, res) => {
  try {
    const staffId =
      typeof req.query.staffId === 'string' ? req.query.staffId : req.staff!.id;
    if (staffId !== req.staff!.id && !isHr(req)) throw new AppError('Not allowed', 403);
    const policy = await getPolicy(String(req.query.leaveType ?? ''));
    const year = yearOf(req.query.year);
    const person = await Staff.findById(staffId)
      .select('startDate createdAt gender employmentStage')
      .lean();
    if (!person) throw new AppError('Staff not found', 404);
    await balanceFor(person, policy, year);
    res.json({ success: true, entries: await ledgerFor(staffId, policy.code, year) });
  } catch (error) {
    respondWithError(res, error, 'Leave ledger');
  }
};

export const adjust: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.params.staffId).select('name').lean();
    if (!staff) throw new AppError('Staff not found', 404);
    const policy = await getPolicy(req.body.leaveType);
    if (policy.accrual === 'none')
      throw new AppError(`${policy.name} isn’t tracked, so it has no balance`);
    await adjustBalance(String(staff._id), policy, req.body.days, req.body.note, {
      id: req.staff!.id,
      name: req.staff!.name,
    });
    await recordAudit(req, {
      action: 'leave.balance_adjust',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      after: { leaveType: policy.code, days: req.body.days, note: req.body.note },
    });
    res.json({ success: true, message: `${policy.name} balance adjusted` });
  } catch (error) {
    respondWithError(res, error, 'Adjust leave balance');
  }
};
