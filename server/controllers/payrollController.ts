import type { Request, RequestHandler } from 'express';
import Loan from '../models/Loan.js';
import PayItem from '../models/PayItem.js';
import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import { hasPermission } from '../lib/permissions.js';
import { formatMonthKey, monthKeyOf, parseMonthKey, workDateOf } from '../lib/time.js';
import { recordAudit, recordAuditSafe } from '../services/auditService.js';
import { getMonthDeductions } from '../services/payrollService.js';
import {
  approveRun,
  calculateRun,
  createRun,
  departmentReport,
  lockRun,
  recalculateRun,
  sendBackRun,
  structureOf,
  structureTotal,
  submitRun,
} from '../services/payrollRunService.js';
import {
  configFor,
  confirmConfig,
  listConfigs,
  rulesOf,
  saveConfig,
} from '../services/payrollConfigService.js';
import {
  bankSchedule,
  emailPayslips,
  payslipBuffer,
  payslipFilename,
  statutorySchedules,
  statutoryWorkbook,
} from '../services/payrollExportService.js';

/** Payslips staff may see: final ones only (never a draft). */
const FINAL = { $or: [{ run: { $exists: false } }, { run: null }, { locked: true }] };

const can = (req: Request, p: Parameters<typeof hasPermission>[1]) =>
  hasPermission(req.staff!.adminRole, p);

const send = (
  res: Parameters<RequestHandler>[1],
  file: { filename: string; contentType?: string; buffer: Buffer },
) => {
  res.setHeader('Content-Type', file.contentType ?? 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
};

// ===================== staff =====================

// GET /payroll/me: the signed-in person's final payslips. [SEC-04]
export const getStaffPayroll: RequestHandler = async (req, res) => {
  try {
    const payrolls = await Payroll.find({ staff: req.staff!.id, ...FINAL })
      .populate({
        path: 'staff',
        select: 'name email department',
        populate: { path: 'department', select: 'name' },
      })
      .sort({ month: -1 });
    res.status(200).json({ success: true, count: payrolls.length, payrolls });
  } catch (error) {
    respondWithError(res, error, 'Get staff payroll');
  }
};

// Staff: this month's (or ?month=YYYY-MM) deductions so far
export const getMyDeductions: RequestHandler = async (req, res) => {
  try {
    const month = String(req.query.month || monthKeyOf(workDateOf(new Date())));
    const result = await getMonthDeductions(req.staff!.id, month);
    if (!result) throw new AppError('month must be in YYYY-MM format');
    res.status(200).json({ success: true, month, ...result });
  } catch (error) {
    respondWithError(res, error, 'Get my deductions');
  }
};

/** A payslip: its owner (once final) or anyone with payroll:read. */
const payslipFor = async (req: Request) => {
  const slip = await Payroll.findById(req.params.id);
  const own = slip && String(slip.staff) === req.staff!.id;
  const final = slip && (!slip.run || slip.locked);
  if (!slip || !((own && final) || can(req, 'payroll:read'))) {
    throw new AppError('Payslip not found', 404);
  }
  return slip;
};

export const getPayslip: RequestHandler = async (req, res) => {
  try {
    res.json({ success: true, payslip: await payslipFor(req) });
  } catch (error) {
    respondWithError(res, error, 'Get payslip');
  }
};

export const payslipPdfHandler: RequestHandler = async (req, res) => {
  try {
    const slip = await payslipFor(req);
    send(res, {
      filename: payslipFilename(slip),
      contentType: 'application/pdf',
      buffer: await payslipBuffer(slip),
    });
  } catch (error) {
    respondWithError(res, error, 'Payslip PDF');
  }
};

// ===================== runs =====================

export const listRuns: RequestHandler = async (_req, res) => {
  try {
    const runs = await PayrollRun.find()
      .select('-config')
      .sort({ month: -1 })
      .limit(36)
      .lean();
    res.json({ success: true, runs });
  } catch (error) {
    respondWithError(res, error, 'List payroll runs');
  }
};

export const getRun: RequestHandler = async (req, res) => {
  try {
    const run = await PayrollRun.findById(req.params.id).lean();
    if (!run) throw new AppError('Payroll run not found', 404);
    const payslips = await Payroll.find({ run: run._id })
      .sort({ 'snapshot.name': 1 })
      .lean();
    const config = await configFor(run.month);
    res.json({
      success: true,
      run,
      payslips,
      rules: {
        version: run.configVersion,
        // A newer version than the run uses (recalculate to pick it up)
        newerVersion: config.version !== run.configVersion ? config.version : null,
      },
    });
  } catch (error) {
    respondWithError(res, error, 'Get payroll run');
  }
};

const runAction =
  (fn: (req: Request) => Promise<unknown>, message: string): RequestHandler =>
  async (req, res) => {
    try {
      const run = await fn(req);
      res.json({ success: true, message, run });
    } catch (error) {
      respondWithError(res, error, message);
    }
  };

export const createRunHandler: RequestHandler = async (req, res) => {
  try {
    const run = await createRun(req, req.body.month);
    res.status(201).json({
      success: true,
      message: `Payroll for ${formatMonthKey(run.month)} started`,
      run,
    });
  } catch (error) {
    respondWithError(
      res,
      error,
      'Create payroll run',
      'There’s already a payroll for that month',
    );
  }
};

export const recalculateHandler = runAction(
  (req) => recalculateRun(req, String(req.params.id)),
  'Recalculated',
);
export const submitHandler = runAction(
  (req) => submitRun(req, String(req.params.id)),
  'Sent for review',
);
export const sendBackHandler = runAction(
  (req) => sendBackRun(req, String(req.params.id), req.body.note),
  'Sent back to draft',
);
export const approveHandler = runAction(
  (req) => approveRun(req, String(req.params.id)),
  'Payroll approved',
);

// Paid: lock, then email payslips in the background (never blocks)
export const lockHandler: RequestHandler = async (req, res) => {
  try {
    const run = await lockRun(req, String(req.params.id), req.body.paymentMethod);
    void emailPayslips(run._id).then((sent) =>
      recordAuditSafe(req, {
        action: 'payroll.payslips_emailed',
        entity: { type: 'PayrollRun', id: run._id, label: run.month },
        meta: { sent },
      }),
    );
    res.json({
      success: true,
      message: 'Marked paid and locked. Payslips are being emailed.',
      run,
    });
  } catch (error) {
    respondWithError(res, error, 'Lock payroll');
  }
};

// ===================== exports and reports =====================

export const bankScheduleHandler: RequestHandler = async (req, res) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = await bankSchedule(String(req.params.id), format);
    await recordAudit(req, {
      action: 'payroll.bank_export',
      entity: { type: 'PayrollRun', id: String(req.params.id), label: file.filename },
      meta: { total: file.total, missing: file.missing.length },
    });
    send(res, file);
  } catch (error) {
    respondWithError(res, error, 'Bank schedule');
  }
};

export const reportHandler: RequestHandler = async (req, res) => {
  try {
    const run = await PayrollRun.findById(req.params.id)
      .select('month status totals')
      .lean();
    if (!run) throw new AppError('Payroll run not found', 404);
    res.json({
      success: true,
      byDepartment: await departmentReport(run._id),
      statutory: ['approved', 'locked'].includes(run.status)
        ? await statutorySchedules(run._id, false)
        : null,
    });
  } catch (error) {
    respondWithError(res, error, 'Payroll report');
  }
};

// Full identifiers (TIN, RSA PIN, NHF): payroll:manage + staff:sensitive
export const statutoryXlsxHandler: RequestHandler = async (req, res) => {
  try {
    if (!can(req, 'staff:sensitive')) {
      throw new AppError(
        'You need access to bank and statutory numbers for this download',
        403,
      );
    }
    const file = await statutoryWorkbook(String(req.params.id));
    await recordAudit(req, {
      action: 'payroll.statutory_export',
      entity: { type: 'PayrollRun', id: String(req.params.id), label: file.filename },
    });
    send(res, {
      ...file,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  } catch (error) {
    respondWithError(res, error, 'Statutory schedules');
  }
};

// ===================== statutory rules =====================

export const listConfigHandler: RequestHandler = async (_req, res) => {
  try {
    res.json({ success: true, versions: await listConfigs() });
  } catch (error) {
    respondWithError(res, error, 'Payroll rules');
  }
};

export const saveConfigHandler: RequestHandler = async (req, res) => {
  try {
    const config = await saveConfig(req, req.body);
    res.status(201).json({
      success: true,
      message: `Saved as version ${config.version}. Have it checked and confirmed before approving payroll with it.`,
      config,
    });
  } catch (error) {
    respondWithError(res, error, 'Save payroll rules');
  }
};

export const confirmConfigHandler: RequestHandler = async (req, res) => {
  try {
    const config = await confirmConfig(req, Number(req.params.version), req.body.note);
    res.json({ success: true, message: `Version ${config.version} confirmed`, config });
  } catch (error) {
    respondWithError(res, error, 'Confirm payroll rules');
  }
};

// ===================== loans and advances =====================

export const listLoans: RequestHandler = async (req, res) => {
  try {
    const filter =
      typeof req.query.status === 'string' && req.query.status !== 'all'
        ? { status: req.query.status }
        : {};
    const loans = await Loan.find(filter)
      .populate('staff', 'name email')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json({ success: true, loans });
  } catch (error) {
    respondWithError(res, error, 'List loans');
  }
};

export const createLoan: RequestHandler = async (req, res) => {
  try {
    const { staffId, ...fields } = req.body;
    const staff = await Staff.findById(staffId).select('name').lean();
    if (!staff) throw new AppError('Staff not found', 404);
    const loan = await Loan.create({
      ...fields,
      staff: staffId,
      balance: fields.principal,
      createdBy: { id: req.staff!.id, name: req.staff!.name },
    });
    await recordAudit(req, {
      action: 'payroll.loan_create',
      entity: { type: 'Loan', id: loan._id, label: `${staff.name} ${loan.kind}` },
      after: fields,
    });
    res.status(201).json({
      success: true,
      message: 'Added. Repayments start with that month’s payroll.',
      loan,
    });
  } catch (error) {
    respondWithError(res, error, 'Create loan');
  }
};

export const cancelLoan: RequestHandler = async (req, res) => {
  try {
    const loan = await Loan.findById(req.params.id);
    if (!loan || loan.status !== 'active')
      throw new AppError('No active loan to cancel', 404);
    if (loan.repayments.length) {
      throw new AppError(
        'Repayments have started. Record the rest as a deduction or adjust it with HR.',
      );
    }
    loan.status = 'cancelled';
    await loan.save();
    await recordAudit(req, {
      action: 'payroll.loan_cancel',
      entity: { type: 'Loan', id: loan._id },
      before: { status: 'active' },
      after: { status: 'cancelled' },
    });
    res.json({ success: true, message: 'Cancelled' });
  } catch (error) {
    respondWithError(res, error, 'Cancel loan');
  }
};

// ===================== one-off items =====================

const assertMonthOpen = async (month: string) => {
  const run = await PayrollRun.findOne({ month }).select('status').lean();
  if (run && !['draft', 'review'].includes(run.status)) {
    throw new AppError(
      `${formatMonthKey(month)}’s payroll is approved. Add this to a later month instead.`,
    );
  }
  return run;
};

export const listItems: RequestHandler = async (req, res) => {
  try {
    if (!parseMonthKey(req.query.month)) throw new AppError('Use ?month=YYYY-MM');
    const items = await PayItem.find({ month: req.query.month })
      .populate('staff', 'name')
      .sort({ createdAt: 1 })
      .lean();
    res.json({ success: true, items });
  } catch (error) {
    respondWithError(res, error, 'List pay items');
  }
};

export const createItem: RequestHandler = async (req, res) => {
  try {
    const { staffId, month, kind, label, amount, taxable } = req.body;
    const staff = await Staff.findById(staffId).select('name').lean();
    if (!staff) throw new AppError('Staff not found', 404);
    const run = await assertMonthOpen(month);
    const item = await PayItem.create({
      staff: staffId,
      month,
      kind,
      label,
      amount,
      taxable: kind === 'reimbursement' ? false : (taxable ?? true),
      createdBy: { id: req.staff!.id, name: req.staff!.name },
    });
    await recordAudit(req, {
      action: 'payroll.item_create',
      entity: { type: 'PayItem', id: item._id, label: `${staff.name}: ${label}` },
      after: { month, kind, amount, taxable: item.taxable },
    });
    if (run) await calculateRun(run._id);
    res.status(201).json({
      success: true,
      message: run ? 'Added and the payroll recalculated' : 'Added',
      item,
    });
  } catch (error) {
    respondWithError(res, error, 'Create pay item');
  }
};

export const deleteItem: RequestHandler = async (req, res) => {
  try {
    const item = await PayItem.findById(req.params.id);
    if (!item) throw new AppError('Item not found', 404);
    const run = await assertMonthOpen(item.month);
    await item.deleteOne();
    await recordAudit(req, {
      action: 'payroll.item_delete',
      entity: { type: 'PayItem', id: item._id, label: item.label },
      before: { month: item.month, kind: item.kind, amount: item.amount },
    });
    if (run) await calculateRun(run._id);
    res.json({ success: true, message: 'Removed' });
  } catch (error) {
    respondWithError(res, error, 'Delete pay item');
  }
};

// ===================== salary structure =====================

const canEditPay = (req: Request) =>
  can(req, 'payroll:manage') || can(req, 'staff:manage');

export const getStructure: RequestHandler = async (req, res) => {
  try {
    if (!can(req, 'payroll:read') && !can(req, 'staff:manage'))
      throw new AppError('Not allowed', 403);
    const staff = await Staff.findById(req.params.staffId).select('salary pay').lean();
    if (!staff) throw new AppError('Staff not found', 404);
    const rules = rulesOf(await configFor(monthKeyOf(workDateOf(new Date()))));
    const { structure, derived } = structureOf(staff, rules);
    res.json({ success: true, structure, derived, total: structureTotal(structure) });
  } catch (error) {
    respondWithError(res, error, 'Salary structure');
  }
};

export const putStructure: RequestHandler = async (req, res) => {
  try {
    if (!canEditPay(req)) throw new AppError('Not allowed', 403);
    const staff = await Staff.findById(req.params.staffId);
    if (!staff) throw new AppError('Staff not found', 404);
    const before = {
      salary: staff.salary,
      pay: staff.pay ? JSON.parse(JSON.stringify(staff.pay)) : null,
    };
    const total = structureTotal({ ...req.body, allowances: req.body.allowances });
    if (total <= 0) throw new AppError('The salary structure adds up to ₦0');
    staff.set({ pay: req.body, salary: total });
    await staff.save();
    await recordAudit(req, {
      action: 'staff.pay_structure',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      before,
      after: { salary: total, pay: req.body },
    });
    res.json({
      success: true,
      message: `Saved. Monthly gross is now ₦${total.toLocaleString('en-NG')}.`,
      total,
    });
  } catch (error) {
    respondWithError(res, error, 'Save salary structure');
  }
};

// ===================== admin lists (existing screens) =====================

export const getAllPayrolls: RequestHandler = async (req, res) => {
  try {
    const filter: Record<string, unknown> = {};
    const { month, status } = req.query;
    if (typeof month === 'string' && parseMonthKey(month)) filter.month = month;
    if (status === 'pending' || status === 'paid') filter.status = status;
    const pagination = optionalPagination(req.query as Record<string, unknown>);
    const { items: payrolls, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Payroll.find(filter)
            .populate({
              path: 'staff',
              select: 'name email department',
              populate: { path: 'department', select: 'name' },
            })
            .sort({ month: -1, createdAt: -1 }),
          pagination,
        ),
      () => Payroll.countDocuments(filter),
    );
    res.status(200).json({
      success: true,
      count: meta?.total ?? payrolls.length,
      payrolls,
      ...(meta && { meta }),
    });
  } catch (error) {
    respondWithError(res, error, 'Get all payrolls');
  }
};

export const getAllSalaryHistory: RequestHandler = async (req, res) => {
  try {
    const { month } = req.query;
    const query: Record<string, unknown> = {};
    if (month) {
      // 'YYYY-MM' (or a date string; only year-month is used) [BUG-10]
      const bounds = parseMonthKey(String(month).slice(0, 7));
      if (!bounds) throw new AppError('month must be YYYY-MM');
      query.date = { $gte: bounds.start, $lte: bounds.end };
    }
    const records = await SalaryHistory.find(query)
      .sort({ date: -1 })
      .populate('staff', 'name email')
      .lean();
    res.json({ success: true, records });
  } catch (error) {
    respondWithError(res, error, 'Salary history');
  }
};
