import fs from 'node:fs';
import type { Request } from 'express';
import ExpenseClaim from '../models/ExpenseClaim.js';
import PayItem from '../models/PayItem.js';
import Payroll from '../models/Payroll.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { uploadPrivateFile } from '../lib/storage.js';
import { addDays, formatMonthKey, parseMonthKey, workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { lineManagerOf } from './leaveRequestService.js';
import { notify, staffWithAdminRoles } from './notifyService.js';
import { assertMonthOpen, calculateRun, nextOpenMonth } from './payrollRunService.js';
import { getSettings } from './settingsService.js';
import type { Id } from '../types/common.js';

/**
 * Expense claims [3.8]. The person builds a draft (lines with receipts),
 * sends it; their line manager approves (if they have one), then finance
 * (`payroll:manage`). Finance's approval adds a non-taxable reimbursement
 * to an open payroll month. Locking that month's run marks the claim paid.
 */
const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });
export const isFinance = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'payroll:manage');
export const canSeeAll = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'payroll:read');
const kobo = (n: number) => Math.round(n * 100) / 100;

type ClaimDoc = InstanceType<typeof ExpenseClaim>;

export const claimOr404 = async (id: Id) => {
  const c = await ExpenseClaim.findById(id);
  if (!c) throw new AppError('Claim not found', 404);
  return c;
};

const isOwner = (req: Request, c: ClaimDoc) => String(c.staff) === req.staff!.id;
const isManager = (req: Request, c: ClaimDoc) =>
  c.manager != null && String(c.manager) === req.staff!.id;

export const canSee = (req: Request, c: ClaimDoc) =>
  isOwner(req, c) || isManager(req, c) || canSeeAll(req);

const ownDraft = async (req: Request, id: Id) => {
  const c = await claimOr404(id);
  if (!isOwner(req, c)) throw new AppError('Claim not found', 404);
  if (c.status !== 'draft')
    throw new AppError('This claim has been sent. Cancel it to make changes.');
  return c;
};

export const createClaim = async (req: Request, title: string) =>
  ExpenseClaim.create({ staff: req.staff!.id, title });

export const renameClaim = async (req: Request, id: Id, title: string) => {
  const c = await ownDraft(req, id);
  c.title = title;
  await c.save();
  return c;
};

/** Add a line (with its receipt, sent as multipart). */
export const addLine = async (
  req: Request,
  id: Id,
  input: { date: Date; category: string; description: string; amount: number },
  file?: Express.Multer.File,
) => {
  try {
    const c = await ownDraft(req, id);
    if (c.lines.length >= 30)
      throw new AppError('Up to 30 lines per claim. Start another claim.');
    const { receiptRequiredOver, maxAgeDays } = (await getSettings()).expenses;
    const today = workDateOf(new Date());
    if (input.date > today) throw new AppError('The date can’t be in the future');
    if (input.date < addDays(today, -maxAgeDays)) {
      throw new AppError(`Expenses older than ${maxAgeDays} days can’t be claimed`);
    }
    if (!file && input.amount > receiptRequiredOver) {
      throw new AppError(
        `Attach a receipt for anything over ₦${receiptRequiredOver.toLocaleString('en-NG')}`,
      );
    }
    const receipt = file
      ? {
          ...(await uploadPrivateFile(file.path, 'expense-receipts')),
          originalName: file.originalname.slice(0, 200),
        }
      : null;
    c.lines.push({ ...input, amount: kobo(input.amount), receipt });
    c.total = kobo(c.lines.reduce((s, l) => s + l.amount, 0));
    await c.save();
    return c;
  } finally {
    if (file?.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
  }
};

export const removeLine = async (req: Request, id: Id, lineId: Id) => {
  const c = await ownDraft(req, id);
  const line = c.lines.id(lineId);
  if (!line) throw new AppError('Line not found', 404);
  line.deleteOne();
  c.total = kobo(c.lines.reduce((s, l) => s + l.amount, 0));
  await c.save();
  return c;
};

export const submitClaim = async (req: Request, id: Id) => {
  const c = await ownDraft(req, id);
  if (!c.lines.length) throw new AppError('Add at least one expense');
  const manager = await lineManagerOf(c.staff);
  c.set({
    status: 'pending',
    stage: manager ? 'manager' : 'finance',
    manager,
    submittedAt: new Date(),
  });
  await c.save();
  await recordAudit(req, {
    action: 'expense.submit',
    entity: { type: 'ExpenseClaim', id: c._id, label: c.title },
    after: { total: c.total, lines: c.lines.length, stage: c.stage },
  });
  await notify(
    manager ? [manager] : await staffWithAdminRoles(['super_admin', 'finance']),
    {
      category: 'approvals',
      title: `${req.staff!.name} claimed ₦${c.total.toLocaleString('en-NG')}`,
      body: c.title,
      link: manager ? '/staff/team-approvals?tab=expenses' : '/admin/expenses',
    },
  );
  return c;
};

/** The person withdraws a draft or a claim nobody has finished approving. */
export const cancelClaim = async (req: Request, id: Id) => {
  const c = await claimOr404(id);
  if (!isOwner(req, c)) throw new AppError('Claim not found', 404);
  if (!['draft', 'pending'].includes(c.status))
    throw new AppError('This claim can’t be cancelled now');
  const from = c.status;
  c.set({ status: 'cancelled', stage: null });
  await c.save();
  await recordAudit(req, {
    action: 'expense.cancel',
    entity: { type: 'ExpenseClaim', id: c._id, label: c.title },
    before: { status: from },
    after: { status: 'cancelled' },
  });
  return c;
};

/**
 * Approve or reject at the current stage. Finance's approval adds the
 * reimbursement to `payMonth` (default: the next open payroll month) and
 * recalculates that month's draft run.
 */
export const decideClaim = async (
  req: Request,
  id: Id,
  input: {
    decision: 'approved' | 'rejected';
    note?: string | null;
    payMonth?: string | null;
  },
) => {
  const result = await withTransaction(async (session) => {
    const c = await ExpenseClaim.findById(id).session(session);
    if (!c) throw new AppError('Claim not found', 404);
    if (c.status !== 'pending') throw new AppError(`This claim is ${c.status}`);
    if (isOwner(req, c)) throw new AppError('You can’t approve your own claim', 403);
    const level = c.stage as 'manager' | 'finance';
    const allowed =
      level === 'manager' ? isManager(req, c) || isFinance(req) : isFinance(req);
    if (!allowed) throw new AppError('This claim is waiting for someone else', 403);
    // Finance can approve at the manager stage too (final)
    const finalLevel = isFinance(req) ? 'finance' : 'manager';
    if (input.decision === 'rejected' && !input.note?.trim())
      throw new AppError('Say why it’s rejected');
    c.approvals.push({
      level: finalLevel,
      decision: input.decision,
      by: actor(req),
      note: input.note ?? undefined,
      at: new Date(),
    });

    let runId: unknown = null;
    if (input.decision === 'rejected') {
      c.set({ status: 'rejected', stage: null });
    } else if (finalLevel === 'manager') {
      c.stage = 'finance';
    } else {
      const month = input.payMonth || (await nextOpenMonth());
      if (!parseMonthKey(month)) throw new AppError('Use a month like 2030-01');
      const run = await assertMonthOpen(month, session);
      runId = run?._id ?? null;
      const [item] = await PayItem.create(
        [
          {
            staff: c.staff,
            month,
            kind: 'reimbursement',
            label: `Expenses: ${c.title}`.slice(0, 120),
            amount: c.total,
            taxable: false,
            source: { kind: 'ExpenseClaim', id: c._id },
            createdBy: actor(req),
          },
        ],
        { session: session ?? undefined },
      );
      c.set({ status: 'approved', stage: null, payMonth: month, payItem: item._id });
    }
    await c.save({ session });
    await recordAudit(
      req,
      {
        action: `expense.${input.decision === 'rejected' ? 'reject' : finalLevel === 'manager' ? 'manager_approve' : 'approve'}`,
        entity: { type: 'ExpenseClaim', id: c._id, label: c.title },
        before: { status: 'pending', stage: level },
        after: {
          status: c.status,
          stage: c.stage,
          payMonth: c.payMonth,
          total: c.total,
          note: input.note ?? null,
        },
      },
      { session },
    );
    return { c, runId };
  });

  // After commit: refresh that month's draft payroll, then tell people
  if (result.runId) await calculateRun(result.runId as Id);
  const c = result.c;
  if (c.status === 'pending' && c.stage === 'finance') {
    await notify(await staffWithAdminRoles(['super_admin', 'finance']), {
      category: 'approvals',
      title: `Expense claim to approve: ₦${c.total.toLocaleString('en-NG')}`,
      body: `${c.title}, approved by ${req.staff!.name}`,
      link: '/admin/expenses',
    });
  } else {
    await notify([c.staff], {
      category: 'pay',
      title:
        c.status === 'approved'
          ? `Your expense claim was approved: ₦${c.total.toLocaleString('en-NG')}`
          : 'Your expense claim was not approved',
      body:
        c.status === 'approved'
          ? `${c.title}. It will be paid with your ${formatMonthKey(c.payMonth!)} salary.`
          : `${c.title}. ${input.note ?? ''}`.trim(),
      link: `/expenses/${c._id}`,
    });
  }
  return c;
};

/**
 * After a run is locked: approved claims whose reimbursement is on a final
 * payslip that month become paid. Idempotent.
 */
export const markPaidForMonth = async (month: string) => {
  const claims = await ExpenseClaim.find({ payMonth: month, status: 'approved' })
    .select('staff title')
    .lean();
  if (!claims.length) return 0;
  const paidStaff = new Set(
    (
      await Payroll.find({
        month,
        status: 'paid',
        staff: { $in: claims.map((c) => c.staff) },
      }).distinct('staff')
    ).map(String),
  );
  const ids = claims.filter((c) => paidStaff.has(String(c.staff))).map((c) => c._id);
  if (!ids.length) return 0;
  const now = new Date();
  await ExpenseClaim.updateMany(
    { _id: { $in: ids }, status: 'approved' },
    { status: 'paid', paidAt: now },
  );
  await recordAudit(null, {
    action: 'expense.paid',
    entity: { type: 'ExpenseClaim', label: `${ids.length} claim(s), ${month}` },
    after: { month, claims: ids.map(String) },
  });
  return ids.length;
};
