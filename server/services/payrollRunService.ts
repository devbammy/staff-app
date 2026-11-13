import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import Attendance from '../models/Attendance.js';
import Department from '../models/Department.js';
import EmployeeProfile from '../models/EmployeeProfile.js';
import Leave from '../models/Leave.js';
import Loan from '../models/Loan.js';
import PayItem from '../models/PayItem.js';
import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import PayrollConfig from '../models/PayrollConfig.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { formatMonthKey, parseMonthKey, workDateOf, monthKeyOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { notify } from './notifyService.js';
import { planRange } from './scheduleService.js';
import { listPolicies } from './leavePolicyService.js';
import { configFor, rulesOf } from './payrollConfigService.js';
import {
  calculatePayslip,
  kobo,
  structureFromSalary,
  type StatutoryRules,
  type Structure,
} from './payrollCalc.js';
import type { Id } from '../types/common.js';

/**
 * Payroll runs [3.4]: build every payslip for a month from the salary
 * structure, statutory rules, penalties, unpaid leave, approved overtime,
 * loans and one-off items; then review → approve (someone else) → lock.
 */
type Actor = { id?: string; name: string };
const actorOf = (req: Request | null): Actor =>
  req?.staff ? { id: req.staff.id, name: req.staff.name } : { name: 'System' };

// ---------- structure ----------

interface PersonLike {
  _id: unknown;
  salary?: number | null;
  pay?: {
    basic?: number | null;
    housing?: number | null;
    transport?: number | null;
    allowances?: Array<{ name: string; amount: number; taxable?: boolean | null }>;
    annualRent?: number | null;
  } | null;
}

export const structureOf = (
  person: PersonLike,
  rules: StatutoryRules,
): { structure: Structure; derived: boolean } => {
  if (person.pay) {
    return {
      derived: false,
      structure: {
        basic: person.pay.basic ?? 0,
        housing: person.pay.housing ?? 0,
        transport: person.pay.transport ?? 0,
        allowances: (person.pay.allowances ?? []).map((a) => ({
          name: a.name,
          amount: a.amount,
          taxable: a.taxable !== false,
        })),
        annualRent: person.pay.annualRent ?? 0,
      },
    };
  }
  return {
    derived: true,
    structure: structureFromSalary(person.salary ?? 0, rules.defaultSplit),
  };
};

export const structureTotal = (s: Structure) =>
  kobo(
    s.basic +
      s.housing +
      s.transport +
      s.allowances.reduce((sum, a) => sum + a.amount, 0),
  );

/** The last day of the month as a work date (UTC midnight), not the instant the month ends. */
const lastDayOf = (monthStart: Date) =>
  new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0));

// ---------- one person's month ----------

const unpaidLeaveDays = async (staffId: Id, month: string, unpaidCodes: string[]) => {
  if (!unpaidCodes.length) return 0;
  const bounds = parseMonthKey(month)!;
  const leaves = await Leave.find({
    staff: staffId,
    status: 'approved',
    leaveType: { $in: unpaidCodes },
    startDate: { $lte: bounds.end },
    endDate: { $gte: bounds.start },
  }).lean();
  let days = 0;
  for (const l of leaves) {
    const from = l.startDate > bounds.start ? l.startDate : bounds.start;
    const to = l.endDate < bounds.end ? l.endDate : lastDayOf(bounds.start);
    days += (await planRange(staffId, from, to)).filter(
      ({ plan }) => plan.kind === 'work',
    ).length;
  }
  return days;
};

/** Everything that feeds one payslip, and the result. */
export const computeFor = async (
  person: PersonLike & { name: string; jobTitle?: string | null; department?: unknown },
  month: string,
  rules: StatutoryRules,
  unpaidCodes: string[],
) => {
  const bounds = parseMonthKey(month)!;
  const { structure } = structureOf(person, rules);
  const days = await planRange(person._id as Id, bounds.start, lastDayOf(bounds.start));
  const workingDays = days.filter(({ plan }) => plan.kind === 'work').length;

  const [penaltyRows, overtime, loans, items, unpaid] = await Promise.all([
    SalaryHistory.find({
      staff: person._id,
      date: { $gte: bounds.start, $lte: bounds.end },
    }).lean(),
    Attendance.aggregate<{ total: number }>([
      {
        $match: {
          staff: person._id,
          date: { $gte: bounds.start, $lte: bounds.end },
          overtimeStatus: 'approved',
        },
      },
      { $group: { _id: null, total: { $sum: '$overtimeMinutes' } } },
    ]),
    Loan.find({
      staff: person._id,
      status: 'active',
      startMonth: { $lte: month },
      balance: { $gt: 0 },
    }).lean(),
    PayItem.find({ staff: person._id, month }).lean(),
    unpaidLeaveDays(person._id as Id, month, unpaidCodes),
  ]);

  // Penalties grouped by reason: 'Late arrival (3 days)'
  const byReason = new Map<string, { count: number; amount: number }>();
  for (const p of penaltyRows) {
    const g = byReason.get(p.reason) ?? { count: 0, amount: 0 };
    g.count += 1;
    g.amount += p.amount;
    byReason.set(p.reason, g);
  }
  const penalties = [...byReason].map(([reason, g]) => ({
    label: `${reason} (${g.count} day${g.count === 1 ? '' : 's'})`,
    amount: g.amount,
  }));

  const result = calculatePayslip({
    structure,
    rules,
    workingDays,
    unpaidLeaveDays: unpaid,
    overtimeMinutes: overtime[0]?.total ?? 0,
    penalties,
    loans: loans.map((l) => ({
      id: l._id,
      label: `${l.kind === 'advance' ? 'Salary advance' : 'Loan'} repayment${l.description ? `: ${l.description}` : ''}`,
      amount: Math.min(l.monthlyInstalment, l.balance),
    })),
    items: items.map((i) => ({
      kind: i.kind,
      label: i.label,
      amount: i.amount,
      taxable: i.taxable,
    })),
  });
  return {
    result,
    penaltyRows: penaltyRows.map((p) => ({
      date: p.date,
      reason: p.reason,
      amount: p.amount,
    })),
  };
};

// ---------- runs ----------

const runOr404 = async (id: Id, session: ClientSession | null = null) => {
  const run = await PayrollRun.findById(id).session(session);
  if (!run) throw new AppError('Payroll run not found', 404);
  return run;
};

const assertEditable = (run: { status: string }) => {
  if (!['draft', 'review'].includes(run.status)) {
    throw new AppError(
      'This payroll is approved, so it can’t change. Correct it with a pay item in a later month.',
    );
  }
};

/** Who's paid in a month: everyone active with pay, not the system admin row. */
const payees = () =>
  Staff.find({
    role: { $ne: 'admin' },
    status: { $ne: 'terminated' },
    salary: { $gt: 0 },
  })
    .select('name salary pay jobTitle department')
    .populate<{ department: { name: string } | null }>('department', 'name')
    .lean();

/** (Re)calculate every payslip in a draft or review run. */
/**
 * One-off items (manual or expense reimbursements) can only go into a month
 * whose payroll isn't approved yet. Returns the run if there is one, so the
 * caller can recalculate it.
 */
export const assertMonthOpen = async (
  month: string,
  session: ClientSession | null = null,
) => {
  const run = await PayrollRun.findOne({ month })
    .select('status')
    .session(session)
    .lean();
  if (run && !['draft', 'review'].includes(run.status)) {
    throw new AppError(
      `${formatMonthKey(month)}’s payroll is approved. Add this to a later month instead.`,
    );
  }
  return run;
};

/** The first month (from this one) whose payroll is still open. */
export const nextOpenMonth = async (from = new Date()) => {
  let key = monthKeyOf(workDateOf(from));
  for (let i = 0; i < 24; i++) {
    const run = await PayrollRun.findOne({ month: key }).select('status').lean();
    if (!run || ['draft', 'review'].includes(run.status)) return key;
    const [y, m] = key.split('-').map(Number);
    key = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  throw new AppError('No open payroll month found');
};

export const calculateRun = async (runId: Id) => {
  const run = await runOr404(runId);
  assertEditable(run);
  const rules = run.config as unknown as StatutoryRules;
  const unpaidCodes = (await listPolicies({ includeInactive: true }))
    .filter((p) => !p.paid)
    .map((p) => p.code);
  const people = await payees();
  const profiles = new Map(
    (
      await EmployeeProfile.find({ staff: { $in: people.map((p) => p._id) } })
        .select('staff bank')
        .lean()
    ).map((p) => [String(p.staff), p]),
  );

  const totals = {
    headcount: 0,
    gross: 0,
    paye: 0,
    pension: 0,
    nhf: 0,
    otherDeductions: 0,
    net: 0,
    employerPension: 0,
    nsitf: 0,
    employerCost: 0,
  };
  const warnings: string[] = [];
  const kept: unknown[] = [];
  for (const person of people) {
    const { result, penaltyRows } = await computeFor(
      person,
      run.month,
      rules,
      unpaidCodes,
    );
    const bank = profiles.get(String(person._id))?.bank;
    if (!bank?.accountNumber)
      warnings.push(`${person.name} has no salary account on record`);
    for (const w of result.warnings) warnings.push(`${person.name}: ${w}`);
    const slip = await Payroll.findOneAndUpdate(
      { staff: person._id, month: run.month },
      {
        $set: {
          run: run._id,
          locked: false,
          baseSalary: result.gross,
          earnings: result.earnings,
          deductions: result.deductions,
          employer: result.employer,
          taxableMonthly: result.taxableMonthly,
          paye: result.paye,
          pension: result.pension,
          nhf: result.nhf,
          totalDeductions: result.totalDeductions,
          deductionBreakdown: penaltyRows,
          netSalary: result.net,
          warnings: result.warnings,
          snapshot: {
            name: person.name,
            jobTitle: person.jobTitle ?? undefined,
            department: person.department?.name ?? undefined,
            bankName: bank?.bankName ?? undefined,
            accountLast4: bank?.accountNumber?.last4 ?? undefined,
          },
          status: 'pending',
        },
      },
      { upsert: true, new: true },
    );
    kept.push(slip._id);
    const employerPension =
      result.employer.find((l) => l.code === 'pension_employer')?.amount ?? 0;
    const nsitf = result.employer.find((l) => l.code === 'nsitf')?.amount ?? 0;
    totals.headcount += 1;
    totals.gross += result.gross;
    totals.paye += result.paye;
    totals.pension += result.pension;
    totals.nhf += result.nhf;
    totals.otherDeductions +=
      result.totalDeductions - result.paye - result.pension - result.nhf;
    totals.net += result.net;
    totals.employerPension += employerPension;
    totals.nsitf += nsitf;
    totals.employerCost += result.gross + employerPension + nsitf;
  }
  // People no longer paid this month (left, salary removed) drop out
  await Payroll.deleteMany({ run: run._id, _id: { $nin: kept } });

  for (const k of Object.keys(totals) as Array<keyof typeof totals>)
    totals[k] = kobo(totals[k]);
  run.set({ totals, warnings, calculatedAt: new Date() });
  await run.save();
  return run;
};

export const createRun = async (req: Request | null, month: string) => {
  if (!parseMonthKey(month)) throw new AppError('Use a month like 2030-01');
  if (month > monthKeyOf(workDateOf(new Date()))) {
    throw new AppError('Payroll can’t be run for a month that hasn’t started');
  }
  if (await PayrollRun.exists({ month })) {
    throw new AppError(`There’s already a payroll for ${formatMonthKey(month)}`, 409);
  }
  if (
    await Payroll.exists({ month, $or: [{ run: { $exists: false } }, { run: null }] })
  ) {
    throw new AppError(
      `${formatMonthKey(month)} was paid before payroll runs existed, so it can’t be run again`,
      409,
    );
  }
  const config = await configFor(month);
  const run = await PayrollRun.create({
    month,
    configVersion: config.version,
    config: rulesOf(config),
    createdBy: actorOf(req),
  });
  await recordAudit(req, {
    action: 'payroll.run_create',
    entity: { type: 'PayrollRun', id: run._id, label: month },
    after: { month, configVersion: config.version },
  });
  return calculateRun(run._id);
};

export const recalculateRun = async (req: Request | null, runId: Id) => {
  const run = await runOr404(runId);
  assertEditable(run);
  // Pick up rule changes made since the run started
  const config = await configFor(run.month);
  run.set({ configVersion: config.version, config: rulesOf(config) });
  await run.save();
  const updated = await calculateRun(run._id);
  await recordAudit(req, {
    action: 'payroll.run_recalculate',
    entity: { type: 'PayrollRun', id: run._id, label: run.month },
    after: { totals: updated.totals },
  });
  return updated;
};

export const submitRun = async (req: Request | null, runId: Id) => {
  const run = await runOr404(runId);
  if (run.status !== 'draft') throw new AppError('Only a draft can be sent for review');
  await calculateRun(run._id);
  const fresh = await runOr404(runId);
  fresh.set({
    status: 'review',
    submittedBy: actorOf(req),
    submittedAt: new Date(),
    sentBackNote: undefined,
  });
  await fresh.save();
  await recordAudit(req, {
    action: 'payroll.run_submit',
    entity: { type: 'PayrollRun', id: run._id, label: run.month },
    before: { status: 'draft' },
    after: { status: 'review', totals: fresh.totals },
  });
  return fresh;
};

export const sendBackRun = async (
  req: Request | null,
  runId: Id,
  note?: string | null,
) => {
  const run = await runOr404(runId);
  if (run.status !== 'review')
    throw new AppError('Only a payroll in review can be sent back');
  run.set({ status: 'draft', sentBackNote: note ?? undefined });
  await run.save();
  await recordAudit(req, {
    action: 'payroll.run_send_back',
    entity: { type: 'PayrollRun', id: run._id, label: run.month },
    before: { status: 'review' },
    after: { status: 'draft', note: note ?? null },
  });
  return run;
};

/**
 * Approve: someone other than the person who sent it for review, with
 * statutory rules an accountant has confirmed. Payslips become final.
 */
export const approveRun = async (req: Request | null, runId: Id) =>
  withTransaction(async (session) => {
    const run = await runOr404(runId, session);
    if (run.status !== 'review')
      throw new AppError('Only a payroll in review can be approved');
    if (
      req?.staff &&
      run.submittedBy?.id &&
      String(run.submittedBy.id) === req.staff.id
    ) {
      throw new AppError(
        'Someone other than the person who prepared it has to approve it',
        403,
      );
    }
    const used = await PayrollConfig.findOne({ version: run.configVersion })
      .session(session)
      .lean();
    if (!used?.confirmedAt) {
      throw new AppError(
        'The tax and statutory rules this payroll uses haven’t been confirmed. Have your accountant check them, confirm them under Payroll → Tax and statutory, then recalculate.',
        409,
      );
    }
    await Payroll.updateMany(
      { run: run._id },
      { $set: { locked: true } },
      { session: session ?? undefined },
    );
    run.set({ status: 'approved', approvedBy: actorOf(req), approvedAt: new Date() });
    await run.save({ session });
    await recordAudit(
      req,
      {
        action: 'payroll.run_approve',
        entity: { type: 'PayrollRun', id: run._id, label: run.month },
        before: { status: 'review' },
        after: { status: 'approved', totals: run.totals },
      },
      { session },
    );
    return run;
  });

/** Paid: mark every payslip paid, record loan repayments, close the run. */
export const lockRun = async (
  req: Request | null,
  runId: Id,
  paymentMethod = 'Bank Transfer',
) => {
  const run = await lockRunTx(req, runId, paymentMethod);
  // Expense claims reimbursed in this run are now paid [3.8]
  // (dynamic import: expenseService imports this module)
  const { markPaidForMonth } = await import('./expenseService.js');
  await markPaidForMonth(run.month);
  // After commit: tell everyone paid [3.7]
  const people = await Payroll.find({ run: run._id }).distinct('staff');
  await notify(people as Id[], {
    category: 'pay',
    title: `Your payslip for ${formatMonthKey(run.month)} is ready`,
    link: '/staff/payroll',
    // The payslip PDF is emailed separately (payrollExportService)
    inAppOnly: true,
  });
  return run;
};

const lockRunTx = async (
  req: Request | null,
  runId: Id,
  paymentMethod = 'Bank Transfer',
) =>
  withTransaction(async (session) => {
    const run = await runOr404(runId, session);
    if (run.status !== 'approved')
      throw new AppError('Approve the payroll before marking it paid');
    const now = new Date();
    const slips = await Payroll.find({ run: run._id }).session(session);
    for (const slip of slips) {
      slip.set({ status: 'paid', paidAt: now, paymentMethod });
      await slip.save({ session });
      for (const line of slip.deductions ?? []) {
        if (line.code !== 'loan' || !line.ref) continue;
        const loan = await Loan.findById(line.ref).session(session);
        if (!loan || loan.repayments.some((r) => String(r.run) === String(run._id)))
          continue;
        loan.repayments.push({
          run: run._id,
          month: run.month,
          amount: line.amount,
          at: now,
        });
        loan.balance = kobo(Math.max(0, loan.balance - line.amount));
        if (loan.balance === 0) loan.status = 'repaid';
        await loan.save({ session });
      }
    }
    run.set({ status: 'locked', lockedBy: actorOf(req), lockedAt: now, paymentMethod });
    await run.save({ session });
    await recordAudit(
      req,
      {
        action: 'payroll.run_lock',
        entity: { type: 'PayrollRun', id: run._id, label: run.month },
        before: { status: 'approved' },
        after: { status: 'locked', paymentMethod, net: run.totals?.net },
      },
      { session },
    );
    return run;
  });

// ---------- reports ----------

export const departmentReport = async (runId: Id) => {
  const slips = await Payroll.find({ run: runId }).lean();
  const rows = new Map<string, Record<string, number>>();
  for (const s of slips) {
    const dept = s.snapshot?.department ?? 'No department';
    const r = rows.get(dept) ?? {
      headcount: 0,
      gross: 0,
      paye: 0,
      pension: 0,
      nhf: 0,
      other: 0,
      net: 0,
      employerPension: 0,
      nsitf: 0,
    };
    r.headcount += 1;
    r.gross += s.baseSalary;
    r.paye += s.paye ?? 0;
    r.pension += s.pension ?? 0;
    r.nhf += s.nhf ?? 0;
    r.other += s.totalDeductions - (s.paye ?? 0) - (s.pension ?? 0) - (s.nhf ?? 0);
    r.net += s.netSalary;
    r.employerPension +=
      s.employer?.find((l) => l.code === 'pension_employer')?.amount ?? 0;
    r.nsitf += s.employer?.find((l) => l.code === 'nsitf')?.amount ?? 0;
    rows.set(dept, r);
  }
  return [...rows]
    .map(([department, r]) => ({
      department,
      ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, kobo(v)])),
      employerCost: kobo(r.gross + r.employerPension + r.nsitf),
    }))
    .sort((a, b) => a.department.localeCompare(b.department));
};

export const departmentNames = async () =>
  (await Department.find().select('name').lean()).map((d) => d.name);
