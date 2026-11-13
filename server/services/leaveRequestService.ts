import fs from 'fs';
import type { Request } from 'express';
import Department from '../models/Department.js';
import Leave from '../models/Leave.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { addDays, workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { uploadPrivateFile } from '../lib/storage.js';
import { recordAudit } from './auditService.js';
import { getSettings } from './settingsService.js';
import { planRange } from './scheduleService.js';
import { eligibility, getPolicy, type PolicyDoc } from './leavePolicyService.js';
import {
  daysByYear,
  projectedAvailable,
  recordReversal,
  recordUsage,
} from './leaveBalanceService.js';
import { reconcileApprovedLeave } from './leaveService.js';
import { notify, staffWithAdminRoles } from './notifyService.js';
import type { Id } from '../types/common.js';

/**
 * Leave requests [3.3]: working-day counting, balance checks, two-step
 * approval (line manager → HR), cancellation and recall.
 */

// ---------- who manages whom ----------

/** Explicit manager, else the department's team lead (never themselves). */
export const lineManagerOf = async (staffId: Id): Promise<string | null> => {
  const person = await Staff.findById(staffId).select('manager department').lean();
  if (!person) return null;
  if (person.manager && String(person.manager) !== String(staffId)) {
    return String(person.manager);
  }
  if (!person.department) return null;
  const dept = await Department.findById(person.department).select('teamLead').lean();
  const lead = dept?.teamLead ? String(dept.teamLead) : null;
  return lead && lead !== String(staffId) ? lead : null;
};

const isHr = (req: Request) => hasPermission(req.staff!.adminRole, 'leave:approve');
const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });

// ---------- counting ----------

/** The days a request counts (working days, or calendar days for some types). */
export const countLeaveDays = async (
  staffId: Id,
  policy: PolicyDoc,
  start: Date,
  end: Date,
) => {
  if (policy.countCalendarDays) {
    const dates: Date[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
    return dates;
  }
  return (await planRange(staffId, start, end))
    .filter(({ plan }) => plan.kind === 'work')
    .map(({ date }) => date);
};

// ---------- clashes ----------

/** Others in the same department off (approved or pending) on overlapping days. */
export const clashesFor = async (staffId: Id, start: Date, end: Date) => {
  const person = await Staff.findById(staffId).select('department').lean();
  if (!person?.department) return [];
  const colleagues = await Staff.find({
    department: person.department,
    _id: { $ne: staffId },
    status: { $ne: 'terminated' },
  })
    .select('_id name')
    .lean();
  if (!colleagues.length) return [];
  const names = new Map(colleagues.map((c) => [String(c._id), c.name]));
  const leaves = await Leave.find({
    staff: { $in: colleagues.map((c) => c._id) },
    status: { $in: ['approved', 'pending'] },
    startDate: { $lte: end },
    endDate: { $gte: start },
  })
    .select('staff startDate endDate status')
    .sort({ startDate: 1 })
    .lean();
  return leaves.map((l) => ({
    name: names.get(String(l.staff)) ?? 'A colleague',
    startDate: l.startDate,
    endDate: l.endDate,
    status: l.status,
  }));
};

// ---------- checking a request ----------

interface Draft {
  leaveType: string;
  startDate: Date;
  endDate: Date;
}

/** Every rule for a new request. Returns what it would cost. */
export const checkRequest = async (
  staffId: Id,
  draft: Draft,
  { hasAttachment = false } = {},
) => {
  const policy = await getPolicy(draft.leaveType);
  const person = await Staff.findById(staffId)
    .select('gender employmentStage status startDate createdAt')
    .lean();
  if (!person) throw new AppError('Staff not found', 404);
  const ok = eligibility(policy, person);
  if (!ok.ok)
    throw new AppError(ok.reason ?? 'That type of leave isn’t available to you');

  const { startDate: start, endDate: end } = draft;
  if (start > end) throw new AppError('End date must be on or after start date');
  const rules = (await getSettings()).leave;
  const span = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (span > rules.maxRequestDays) {
    throw new AppError(`A single request can be at most ${rules.maxRequestDays} days`);
  }
  const today = workDateOf(new Date());
  if (start < today) {
    if (!policy.backdatable) throw new AppError('Leave must start today or later');
    if (start < addDays(today, -rules.maxBackdateDays)) {
      throw new AppError(
        `${policy.name} can be backdated by at most ${rules.maxBackdateDays} days`,
      );
    }
  }

  const dates = await countLeaveDays(staffId, policy, start, end);
  if (dates.length === 0) {
    throw new AppError(
      'Those dates are all rest days or holidays for you, so there’s nothing to request',
    );
  }

  const overlapping = await Leave.exists({
    staff: staffId,
    status: { $in: ['pending', 'approved'] },
    startDate: { $lte: end },
    endDate: { $gte: start },
  });
  if (overlapping)
    throw new AppError('You already have a leave request covering these dates');

  // Balance, per calendar year the request touches, counting what will
  // have accrued by the last day requested in that year
  const perYear = daysByYear(dates);
  const balances: Array<{ year: number; available: number }> = [];
  if (policy.accrual !== 'none') {
    for (const [year, days] of perYear) {
      const lastInYear = dates.filter((d) => d.getUTCFullYear() === year).at(-1)!;
      const available = await projectedAvailable(person, policy, year, lastInYear);
      balances.push({ year, available });
      if (days > available) {
        throw new AppError(
          `You'll have ${available} day${available === 1 ? '' : 's'} of ${policy.name.toLowerCase()}${perYear.size > 1 ? ` in ${year}` : ''} by then, and this needs ${days}.`,
        );
      }
    }
  }

  const needsAttachment =
    policy.attachmentRequiredOverDays != null &&
    dates.length > policy.attachmentRequiredOverDays;
  if (needsAttachment && !hasAttachment) {
    throw new AppError(
      policy.attachmentRequiredOverDays === 0
        ? `Attach a supporting document for ${policy.name.toLowerCase()}`
        : `Attach a supporting document (for example a sick note) for ${policy.name.toLowerCase()} over ${policy.attachmentRequiredOverDays} days`,
    );
  }

  return { policy, dates, days: dates.length, perYear, balances, needsAttachment };
};

// ---------- applying ----------

export const applyForLeave = async (
  req: Request,
  input: Draft & { reason?: string },
  file?: Express.Multer.File,
) => {
  const staffId = req.staff!.id;
  try {
    const { policy, days } = await checkRequest(staffId, input, {
      hasAttachment: Boolean(file),
    });
    const stored = file ? await uploadPrivateFile(file.path, 'leave-attachments') : null;
    const manager = await lineManagerOf(staffId);
    const leave = await Leave.create({
      staff: staffId,
      leaveType: policy.code,
      startDate: input.startDate,
      endDate: input.endDate,
      days,
      reason: input.reason,
      status: 'pending',
      stage: manager ? 'manager' : 'hr',
      ...(stored && file
        ? {
            attachment: {
              ...stored,
              originalName: file.originalname,
              mimeType: file.mimetype,
            },
          }
        : {}),
    });
    await recordAudit(req, {
      action: 'leave.request',
      entity: { type: 'Leave', id: leave._id, label: policy.name },
      after: {
        leaveType: policy.code,
        startDate: input.startDate,
        endDate: input.endDate,
        days,
      },
    });
    const when = `${dayText(input.startDate)} to ${dayText(input.endDate)}`;
    await notify(
      manager ? [manager] : await staffWithAdminRoles(['super_admin', 'hr_admin']),
      {
        category: 'approvals',
        title: `${req.staff!.name} asked for ${policy.name.toLowerCase()}`,
        body: `${when} (${days} working day${days === 1 ? '' : 's'})`,
        link: manager ? '/staff/team-approvals' : '/admin/leaves',
      },
    );
    return leave;
  } finally {
    if (file?.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
  }
};

/** 'Mon 3 Mar' for a work date */
const dayText = (d: Date) =>
  d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

// ---------- deciding ----------

/** Can this person act on this request at its current stage? */
export const canDecide = async (
  req: Request,
  leave: { staff: unknown; stage?: string | null },
) => {
  if (String(leave.staff) === req.staff!.id) return false;
  if (isHr(req)) return true;
  if ((leave.stage ?? 'hr') !== 'manager') return false;
  return (await lineManagerOf(leave.staff as Id)) === req.staff!.id;
};

/**
 * Approve or reject. A line manager's approval moves the request to HR;
 * HR's approval (at either stage) is final and books the days: the ledger
 * usage, plus turning any past absences into leave. [BUG-12]
 */
export const decideLeave = async (
  req: Request,
  leaveId: Id,
  decision: 'approved' | 'rejected',
  note?: string | null,
) => {
  const leave = await decideLeaveTx(req, leaveId, decision, note);
  const what = `${leave.leaveType} from ${dayText(leave.startDate)} to ${dayText(leave.endDate)}`;
  if (leave.status === 'pending' && leave.stage === 'hr') {
    await notify(await staffWithAdminRoles(['super_admin', 'hr_admin']), {
      category: 'approvals',
      title: 'Leave to approve',
      body: `${req.staff!.name} approved ${what}. HR has the final say.`,
      link: '/admin/leaves',
    });
  } else {
    await notify([leave.staff as Id], {
      category: 'leave',
      title: `Your leave was ${leave.status === 'approved' ? 'approved' : 'not approved'}`,
      body: `${what}${note ? `. Note: ${note}` : ''}`,
      link: '/staff/leave',
    });
  }
  return leave;
};

const decideLeaveTx = async (
  req: Request,
  leaveId: Id,
  decision: 'approved' | 'rejected',
  note?: string | null,
) =>
  withTransaction(async (session) => {
    const leave = await Leave.findById(leaveId).session(session);
    if (!leave) throw new AppError('Leave not found', 404);
    if (leave.status !== 'pending')
      throw new AppError(`This request was already ${leave.status}`);
    if (!(await canDecide(req, leave))) {
      throw new AppError(
        String(leave.staff) === req.staff!.id
          ? 'You can’t decide your own leave'
          : 'This request is waiting for someone else',
        403,
      );
    }
    const hr = isHr(req);
    const level = (leave.stage ?? 'hr') === 'manager' && !hr ? 'manager' : 'hr';
    leave.approvals.push({
      level,
      decision,
      by: actor(req),
      at: new Date(),
      note: note ?? undefined,
    });

    let final = false;
    if (decision === 'rejected') {
      leave.status = 'rejected';
      leave.stage = null;
      final = true;
    } else if (level === 'manager') {
      leave.stage = 'hr';
    } else {
      leave.status = 'approved';
      leave.stage = null;
      final = true;
      const policy = await getPolicy(leave.leaveType).catch(() => null);
      if (policy) {
        const dates = await countLeaveDays(
          leave.staff,
          policy,
          leave.startDate,
          leave.endDate,
        );
        leave.days = dates.length;
        await recordUsage(leave, policy, daysByYear(dates), session);
      }
      leave.reconciliation = await reconcileApprovedLeave(leave, new Date(), session);
    }
    if (final) {
      leave.reviewedByEmail = req.admin?.email ?? null;
      leave.reviewedAt = new Date();
    }
    await leave.save({ session });

    await recordAudit(
      req,
      {
        action: final ? `leave.${decision}` : 'leave.manager_approved',
        entity: { type: 'Leave', id: leave._id, label: leave.leaveType },
        before: { status: 'pending' },
        after: { status: leave.status, stage: leave.stage },
        meta: {
          staff: String(leave.staff),
          level,
          note: note ?? null,
          reconciliation: leave.reconciliation,
        },
      },
      { session },
    );
    return leave;
  });

// ---------- cancelling and recalling ----------

/**
 * The person cancels their own request: any pending one, or an approved
 * one that hasn't started (its days go back to the balance).
 */
export const cancelLeave = async (req: Request, leaveId: Id) =>
  withTransaction(async (session) => {
    const leave = await Leave.findOne({ _id: leaveId, staff: req.staff!.id }).session(
      session,
    );
    if (!leave) throw new AppError('Leave not found', 404);
    const today = workDateOf(new Date());
    if (leave.status === 'approved' && leave.startDate <= today) {
      throw new AppError(
        'This leave has started. Ask your team lead or HR to end it early.',
      );
    }
    if (!['pending', 'approved'].includes(leave.status)) {
      throw new AppError(`This request is already ${leave.status}`);
    }
    const wasApproved = leave.status === 'approved';
    if (wasApproved) {
      const policy = await getPolicy(leave.leaveType).catch(() => null);
      if (policy) {
        const dates = await countLeaveDays(
          leave.staff,
          policy,
          leave.startDate,
          leave.endDate,
        );
        await recordReversal(
          leave,
          policy,
          daysByYear(dates),
          'cancel',
          'Leave cancelled',
          session,
        );
      }
    }
    leave.status = 'cancelled';
    leave.stage = null;
    leave.cancelledAt = new Date();
    await leave.save({ session });
    await recordAudit(
      req,
      {
        action: 'leave.cancel',
        entity: { type: 'Leave', id: leave._id, label: leave.leaveType },
        before: { status: wasApproved ? 'approved' : 'pending' },
        after: { status: 'cancelled' },
      },
      { session },
    );
    return leave;
  });

/**
 * End an approved leave early (the person returns on `returnDate`). Their
 * line manager or HR does this; unused days go back to the balance.
 */
export const recallLeave = async (
  req: Request,
  leaveId: Id,
  returnDate: Date,
  note?: string | null,
) => {
  const leave = await recallLeaveTx(req, leaveId, returnDate, note);
  await notify([leave.staff as Id], {
    category: 'leave',
    title: 'Your leave was ended early',
    body: `Please return on ${dayText(returnDate)}${note ? `. Note: ${note}` : ''}.`,
    link: '/staff/leave',
  });
  return leave;
};

const recallLeaveTx = async (
  req: Request,
  leaveId: Id,
  returnDate: Date,
  note?: string | null,
) =>
  withTransaction(async (session) => {
    const leave = await Leave.findById(leaveId).session(session);
    if (!leave) throw new AppError('Leave not found', 404);
    if (leave.status !== 'approved')
      throw new AppError('Only approved leave can be ended early');
    const hr = isHr(req);
    const manager = (await lineManagerOf(leave.staff)) === req.staff!.id;
    if (!hr && !manager)
      throw new AppError('Only their team lead or HR can end this leave', 403);
    if (returnDate <= leave.startDate) {
      throw new AppError(
        'They have to return after the leave starts. To call it off, cancel it instead.',
      );
    }
    if (returnDate > leave.endDate)
      throw new AppError('That’s after the leave ends anyway');

    const newEnd = addDays(returnDate, -1);
    const policy = await getPolicy(leave.leaveType).catch(() => null);
    if (policy) {
      const unused = await countLeaveDays(leave.staff, policy, returnDate, leave.endDate);
      await recordReversal(
        leave,
        policy,
        daysByYear(unused),
        'recall',
        `Returned on ${returnDate.toISOString().slice(0, 10)}`,
        session,
      );
      leave.days = Math.max(0, (leave.days ?? 0) - unused.length);
    }
    const before = { endDate: leave.endDate };
    leave.originalEndDate = leave.originalEndDate ?? leave.endDate;
    leave.endDate = newEnd;
    leave.recalledAt = new Date();
    leave.set('recalledBy', actor(req));
    await leave.save({ session });
    await recordAudit(
      req,
      {
        action: 'leave.recall',
        entity: { type: 'Leave', id: leave._id, label: leave.leaveType },
        before,
        after: { endDate: newEnd },
        meta: { staff: String(leave.staff), note: note ?? null },
      },
      { session },
    );
    return leave;
  });
