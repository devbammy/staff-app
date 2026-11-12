import ExcelJS from 'exceljs';
import EmployeeProfile from '../models/EmployeeProfile.js';
import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { decryptValue, maskValue } from '../lib/crypto.js';
import { safeCell, toCsv } from '../lib/csv.js';
import { sendEmail } from '../lib/email.js';
import { logger } from '../lib/logger.js';
import { formatMonthKey } from '../lib/time.js';
import { payslipPdf } from './payslipPdf.js';
import type { Id } from '../types/common.js';

/**
 * What leaves the payroll [3.4]: payslip PDFs (download and email), the
 * bank payment schedule, and statutory remittance schedules.
 */
const COMPANY = 'StarTech One Nigeria Limited';

type Slip = InstanceType<typeof Payroll>;

export const payslipBuffer = (slip: Slip) =>
  payslipPdf({
    company: COMPANY,
    month: slip.month,
    name: slip.snapshot?.name ?? 'Staff',
    jobTitle: slip.snapshot?.jobTitle,
    department: slip.snapshot?.department,
    bank:
      slip.snapshot?.bankName && slip.snapshot?.accountLast4
        ? `${slip.snapshot.bankName}, account ending ${slip.snapshot.accountLast4}`
        : slip.snapshot?.bankName,
    earnings: (slip.earnings ?? [{ label: 'Salary', amount: slip.baseSalary }]).map(
      (l) => ({
        label: l.label,
        amount: l.amount,
      }),
    ),
    deductions: (
      slip.deductions ??
      slip.deductionBreakdown.map((d) => ({
        label: d.reason ?? 'Deduction',
        amount: d.amount ?? 0,
      }))
    ).map((l) => ({ label: l.label, amount: l.amount })),
    employer: (slip.employer ?? []).map((l) => ({ label: l.label, amount: l.amount })),
    gross: slip.baseSalary,
    totalDeductions: slip.totalDeductions,
    net: slip.netSalary,
    status: slip.status,
    paidAt: slip.paidAt,
  });

export const payslipFilename = (slip: Slip) =>
  `payslip-${slip.month}-${(slip.snapshot?.name ?? 'staff').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;

/** Email everyone their payslip (after the run is paid). Never throws. */
export const emailPayslips = async (runId: Id) => {
  const slips = await Payroll.find({ run: runId, emailedAt: { $exists: false } });
  const emails = new Map(
    (
      await Staff.find({ _id: { $in: slips.map((s) => s.staff) } })
        .select('email name')
        .lean()
    ).map((s) => [String(s._id), s]),
  );
  let sent = 0;
  for (const slip of slips) {
    const person = emails.get(String(slip.staff));
    if (!person?.email) continue;
    try {
      const content = await payslipBuffer(slip);
      const ok = await sendEmail({
        to: person.email,
        subject: `Your payslip for ${formatMonthKey(slip.month)}`,
        text: `Hello ${person.name.split(' ')[0]},\n\nYour payslip for ${formatMonthKey(slip.month)} is attached. You can also see it under Pay in StarTech Staff.\n\nStarTech HR`,
        attachments: [{ filename: payslipFilename(slip), content }],
      });
      if (ok) {
        slip.emailedAt = new Date();
        await slip.save();
        sent += 1;
      }
    } catch (error) {
      logger.error({ err: error, payroll: String(slip._id) }, 'Payslip email failed');
    }
  }
  return sent;
};

const runFinal = async (runId: Id) => {
  const run = await PayrollRun.findById(runId).lean();
  if (!run) throw new AppError('Payroll run not found', 404);
  if (!['approved', 'locked'].includes(run.status)) {
    throw new AppError(
      'Approve the payroll first. Exports are made from approved figures only.',
    );
  }
  return run;
};

const profilesFor = async (staffIds: unknown[]) =>
  new Map(
    (await EmployeeProfile.find({ staff: { $in: staffIds } }).lean()).map((p) => [
      String(p.staff),
      p,
    ]),
  );

/** Bank payment schedule: one row per person with net pay. */
export const bankSchedule = async (runId: Id, format: 'csv' | 'xlsx') => {
  const run = await runFinal(runId);
  const slips = await Payroll.find({ run: runId, netSalary: { $gt: 0 } })
    .sort({ 'snapshot.name': 1 })
    .lean();
  const profiles = await profilesFor(slips.map((s) => s.staff));
  const narration = `Salary ${formatMonthKey(run.month)}`;
  const header = [
    'Beneficiary name',
    'Account number',
    'Bank',
    'Amount',
    'Narration',
    'Check',
  ];
  const missing: string[] = [];
  const rows = slips.map((s) => {
    const bank = profiles.get(String(s.staff))?.bank;
    const account = bank?.accountNumber ? decryptValue(bank.accountNumber) : null;
    if (!account) missing.push(s.snapshot?.name ?? String(s.staff));
    return [
      bank?.accountName || s.snapshot?.name || '',
      account ?? '',
      bank?.bankName ?? '',
      s.netSalary,
      narration,
      account ? '' : 'Missing bank details',
    ];
  });
  const total = slips.reduce((sum, s) => sum + s.netSalary, 0);
  const filename = `bank-schedule-${run.month}.${format}`;
  if (format === 'csv') {
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      buffer: Buffer.from(toCsv([header, ...rows]), 'utf8'),
      missing,
      total,
    };
  }
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Payments');
  sheet.addRow(header).font = { bold: true };
  for (const r of rows) {
    const row = sheet.addRow(r.map((v) => (typeof v === 'string' ? safeCell(v) : v)));
    // Keep leading zeros in account numbers
    row.getCell(2).numFmt = '@';
  }
  sheet.addRow([]);
  sheet.addRow(['Total', '', '', total]).font = { bold: true };
  sheet.columns.forEach((c) => (c.width = 22));
  sheet.getColumn(4).numFmt = '#,##0.00';
  return {
    filename,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    missing,
    total,
  };
};

/**
 * Statutory remittance schedules: PAYE (with TIN), pension by PFA (with
 * RSA PIN), NHF and NSITF. Identifiers are masked unless `reveal`.
 */
export const statutorySchedules = async (runId: Id, reveal: boolean) => {
  const run = await runFinal(runId);
  const slips = await Payroll.find({ run: runId }).sort({ 'snapshot.name': 1 }).lean();
  const profiles = await profilesFor(slips.map((s) => s.staff));
  const id = (v: Parameters<typeof decryptValue>[0]) =>
    v ? (reveal ? decryptValue(v) : maskValue(v)) : null;
  const amt = (s: (typeof slips)[number], code: string) =>
    [...(s.deductions ?? []), ...(s.employer ?? [])].find((l) => l.code === code)
      ?.amount ?? 0;

  const paye = slips
    .filter((s) => (s.paye ?? 0) > 0)
    .map((s) => {
      const p = profiles.get(String(s.staff));
      return {
        name: s.snapshot?.name ?? '',
        tin: id(p?.taxId),
        state: p?.address?.state ?? null,
        taxable: s.taxableMonthly ?? 0,
        paye: s.paye ?? 0,
      };
    });
  const pensionRows = slips
    .filter((s) => amt(s, 'pension') > 0 || amt(s, 'pension_employer') > 0)
    .map((s) => {
      const p = profiles.get(String(s.staff));
      return {
        name: s.snapshot?.name ?? '',
        pfa: p?.pension?.pfa ?? null,
        rsaPin: id(p?.pension?.rsaPin),
        employee: amt(s, 'pension'),
        employer: amt(s, 'pension_employer'),
      };
    });
  const byPfa = new Map<
    string,
    { pfa: string; employee: number; employer: number; people: number }
  >();
  for (const r of pensionRows) {
    const key = r.pfa ?? 'No PFA on record';
    const g = byPfa.get(key) ?? { pfa: key, employee: 0, employer: 0, people: 0 };
    g.employee += r.employee;
    g.employer += r.employer;
    g.people += 1;
    byPfa.set(key, g);
  }
  const nhf = slips
    .filter((s) => (s.nhf ?? 0) > 0)
    .map((s) => ({
      name: s.snapshot?.name ?? '',
      nhfNumber: id(profiles.get(String(s.staff))?.nhfNumber),
      amount: s.nhf ?? 0,
    }));
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
  return {
    month: run.month,
    paye: { total: sum(paye.map((r) => r.paye)), rows: paye },
    pension: {
      employee: sum(pensionRows.map((r) => r.employee)),
      employer: sum(pensionRows.map((r) => r.employer)),
      byPfa: [...byPfa.values()].map((g) => ({
        ...g,
        employee: sum([g.employee]),
        employer: sum([g.employer]),
      })),
      rows: pensionRows,
    },
    nhf: { total: sum(nhf.map((r) => r.amount)), rows: nhf },
    nsitf: { total: sum(slips.map((s) => amt(s, 'nsitf'))) },
  };
};

export const statutoryWorkbook = async (runId: Id) => {
  const r = await statutorySchedules(runId, true);
  const wb = new ExcelJS.Workbook();
  const sheet = (
    name: string,
    header: string[],
    rows: Array<Array<string | number | null>>,
  ) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(header).font = { bold: true };
    for (const row of rows)
      ws.addRow(row.map((v) => (typeof v === 'string' ? safeCell(v) : v)));
    ws.columns.forEach((c) => (c.width = 22));
  };
  sheet(
    'PAYE',
    ['Name', 'TIN', 'State', 'Taxable pay', 'PAYE'],
    r.paye.rows.map((x) => [x.name, x.tin, x.state, x.taxable, x.paye]),
  );
  sheet(
    'Pension',
    ['Name', 'PFA', 'RSA PIN', 'Employee', 'Employer'],
    r.pension.rows.map((x) => [x.name, x.pfa, x.rsaPin, x.employee, x.employer]),
  );
  sheet(
    'Pension by PFA',
    ['PFA', 'People', 'Employee', 'Employer', 'Total'],
    r.pension.byPfa.map((g) => [
      g.pfa,
      g.people,
      g.employee,
      g.employer,
      Math.round((g.employee + g.employer) * 100) / 100,
    ]),
  );
  sheet(
    'NHF',
    ['Name', 'NHF number', 'Amount'],
    r.nhf.rows.map((x) => [x.name, x.nhfNumber, x.amount]),
  );
  sheet('NSITF', ['Month', 'Employer contribution'], [[r.month, r.nsitf.total]]);
  return {
    filename: `statutory-${r.month}.xlsx`,
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
  };
};
