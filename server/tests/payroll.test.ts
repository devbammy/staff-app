import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Attendance from '../models/Attendance.js';
import AuditLog from '../models/AuditLog.js';
import EmployeeProfile from '../models/EmployeeProfile.js';
import Leave from '../models/Leave.js';
import Loan from '../models/Loan.js';
import Payroll from '../models/Payroll.js';
import PayrollConfig from '../models/PayrollConfig.js';
import PayrollRun from '../models/PayrollRun.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { sentEmails } from '../lib/email.js';
import { encryptValue } from '../lib/crypto.js';
import {
  annualTax,
  calculatePayslip,
  structureFromSalary,
} from '../services/payrollCalc.js';
import { DEFAULT_RULES, listConfigs } from '../services/payrollConfigService.js';
import { isMonthLocked } from '../services/attendanceService.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const at = (day: string, hhmm = '12:00') => new Date(`${day}T${hhmm}:00+01:00`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at('2030-02-15'));
});
afterEach(() => vi.useRealTimers());

const admin = {
  get: (url: string) => request(app).get(url).set('Cookie', adminCookie()),
  post: (url: string, body: object = {}) =>
    request(app).post(url).set('Cookie', adminCookie()).send(body),
};
const as = (who: { _id: unknown }) => ({
  get: (url: string) => request(app).get(url).set('Cookie', staffCookie(who)),
  post: (url: string, body: object = {}) =>
    request(app).post(url).set('Cookie', staffCookie(who)).send(body),
});
const confirmRules = async () => {
  await listConfigs();
  await PayrollConfig.updateMany(
    {},
    { confirmedAt: new Date(), confirmedBy: { name: 'Accountant' } },
  );
};
const slipOf = async (staffId: unknown, month = '2030-01') =>
  (await Payroll.findOne({ staff: staffId, month }).lean())!;
const line = (lines: Array<{ code: string; amount: number }> | undefined, code: string) =>
  lines?.find((l) => l.code === code)?.amount;

describe('payslip arithmetic [3.4]', () => {
  const rules = DEFAULT_RULES;

  it('applies the PAYE bands', () => {
    expect(annualTax(rules.payeBands, 800_000)).toBe(0);
    expect(annualTax(rules.payeBands, 3_000_000)).toBe(330_000);
    expect(annualTax(rules.payeBands, 5_445_000)).toBe(770_100);
  });

  it('works out a ₦500,000 salary with the default split', () => {
    const r = calculatePayslip({
      structure: structureFromSalary(500_000, rules.defaultSplit),
      rules,
      workingDays: 22,
    });
    // 8% of basic+housing+transport, 2.5% of basic
    expect(r).toMatchObject({ gross: 500_000, pension: 40_000, nhf: 6_250 });
    // (6,000,000 − 480,000 − 75,000) → 770,100 a year
    expect(r.paye).toBe(64_175);
    expect(r.net).toBe(389_575);
    expect(line(r.employer, 'pension_employer')).toBe(50_000);
    expect(line(r.employer, 'nsitf')).toBe(5_000);
  });

  it('taxes a bonus once, not as if paid every month, and gives rent relief', () => {
    const structure = structureFromSalary(500_000, rules.defaultSplit);
    const base = calculatePayslip({ structure, rules, workingDays: 22 });
    const withBonus = calculatePayslip({
      structure,
      rules,
      workingDays: 22,
      items: [{ kind: 'bonus', label: 'Bonus', amount: 100_000, taxable: true }],
    });
    expect(withBonus.paye - base.paye).toBe(18_000);
    const reimbursed = calculatePayslip({
      structure,
      rules,
      workingDays: 22,
      items: [{ kind: 'reimbursement', label: 'Fuel', amount: 20_000, taxable: true }],
    });
    expect(reimbursed.paye).toBe(base.paye);
    // 20% of ₦1.2m rent = ₦240,000 off chargeable income → 18% of it / 12
    const rent = calculatePayslip({
      structure: { ...structure, annualRent: 1_200_000 },
      rules,
      workingDays: 22,
    });
    expect(base.paye - rent.paye).toBe(3_600);
  });

  it('deducts unpaid leave at the daily rate and never pays below zero', () => {
    const structure = structureFromSalary(220_000, rules.defaultSplit);
    const r = calculatePayslip({ structure, rules, workingDays: 22, unpaidLeaveDays: 2 });
    expect(line(r.earnings, 'unpaid_leave')).toBe(-20_000);
    expect(r.gross).toBe(200_000);
    const broke = calculatePayslip({
      structure,
      rules,
      workingDays: 22,
      loans: [{ id: 'x', label: 'Loan', amount: 500_000 }],
    });
    expect(broke.net).toBe(0);
    expect(broke.warnings[0]).toMatch(/more than pay/);
  });
});

describe('payroll runs [3.4]', () => {
  it('builds payslips from structure, penalties of that month only, unpaid leave, loans and items', async () => {
    const s = await createStaff({ salary: 300_000 });
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(s._id, new Date('2030-01-08'), 500, 'Late arrival');
    await handleSalaryDeduction(s._id, new Date('2030-02-04'), 500, 'Late arrival');
    await Leave.create({
      staff: s._id,
      leaveType: 'unpaid leave',
      startDate: new Date('2030-01-14'),
      endDate: new Date('2030-01-14'),
      status: 'approved',
    });
    await Loan.create({
      staff: s._id,
      kind: 'advance',
      principal: 50_000,
      monthlyInstalment: 20_000,
      startMonth: '2030-01',
      balance: 50_000,
    });
    await admin
      .post('/api/payroll/items', {
        staffId: String(s._id),
        month: '2030-01',
        kind: 'reimbursement',
        label: 'Fuel',
        amount: 15_000,
      })
      .expect(201);

    const res = await admin.post('/api/payroll/runs', { month: '2030-01' });
    expect(res.status).toBe(201);
    const slip = await slipOf(s._id);
    expect(slip.deductions!.find((l) => l.code === 'penalty')).toMatchObject({
      label: 'Late arrival (2 days)',
      amount: 1000,
    });
    expect(line(slip.deductions, 'loan')).toBe(20_000);
    // January 2030 has 23 weekdays: one unpaid day
    expect(line(slip.earnings, 'unpaid_leave')).toBe(-13_043.48);
    expect(line(slip.earnings, 'reimbursement')).toBe(15_000);
    expect(slip.locked).toBe(false);
    // The seeded system admin isn't paid
    expect(await Payroll.countDocuments({ run: res.body.run._id })).toBe(1);
    expect(res.body.run.warnings.join(' ')).toMatch(/no salary account/);
  });

  it('refuses bad, future and duplicate months', async () => {
    await createStaff();
    expect(
      (await admin.post('/api/payroll/runs', { month: 'January 2030' })).status,
    ).toBe(400);
    expect((await admin.post('/api/payroll/runs', { month: '2030-03' })).status).toBe(
      400,
    );
    await admin.post('/api/payroll/runs', { month: '2030-01' }).expect(201);
    expect((await admin.post('/api/payroll/runs', { month: '2030-01' })).status).toBe(
      409,
    );
  });

  it('draft → review → approved by someone else, only with confirmed rules → paid and locked', async () => {
    const s = await createStaff({ salary: 200_000 });
    const finance = await createStaff({ adminRole: 'finance' });
    await Loan.create({
      staff: s._id,
      kind: 'loan',
      principal: 30_000,
      monthlyInstalment: 20_000,
      startMonth: '2030-01',
      balance: 30_000,
    });
    const run = (await as(finance).post('/api/payroll/runs', { month: '2030-01' })).body
      .run;
    await as(finance).post(`/api/payroll/runs/${run._id}/submit`).expect(200);

    // Not the person who prepared it
    expect((await as(finance).post(`/api/payroll/runs/${run._id}/approve`)).status).toBe(
      403,
    );
    // Rules not confirmed by an accountant yet
    const unconfirmed = await admin.post(`/api/payroll/runs/${run._id}/approve`);
    expect(unconfirmed.status).toBe(409);
    expect(unconfirmed.body.message).toMatch(/accountant/);
    await as(finance)
      .post('/api/payroll/config/1/confirm', { note: 'Checked by Okafor & Co.' })
      .expect(200);
    await admin.post(`/api/payroll/runs/${run._id}/approve`).expect(200);
    expect((await slipOf(s._id)).locked).toBe(true);

    // Approved: nothing can change
    expect((await admin.post(`/api/payroll/runs/${run._id}/recalculate`)).status).toBe(
      400,
    );
    const lateItem = await admin.post('/api/payroll/items', {
      staffId: String(s._id),
      month: '2030-01',
      kind: 'bonus',
      label: 'Late bonus',
      amount: 1,
    });
    expect(lateItem.status).toBe(400);
    expect(lateItem.body.message).toMatch(/later month/);

    await admin
      .post(`/api/payroll/runs/${run._id}/lock`, { paymentMethod: 'Bank Transfer' })
      .expect(200);
    expect((await slipOf(s._id)).status).toBe('paid');
    expect(await Loan.findOne({ staff: s._id }).lean()).toMatchObject({
      balance: 10_000,
      status: 'active',
    });
    expect((await admin.post(`/api/payroll/runs/${run._id}/lock`)).status).toBe(400);
    const actions = (await AuditLog.find({ action: /^payroll\.run_/ }).lean()).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'payroll.run_create',
        'payroll.run_submit',
        'payroll.run_approve',
        'payroll.run_lock',
      ]),
    );
    // Payslips are emailed with the PDF attached
    await vi.waitFor(() => {
      const mail = sentEmails().find((m) => m.subject.includes('January 2030'));
      expect(mail?.attachments?.[0].filename).toMatch(/\.pdf$/);
    });
  });

  it('a draft doesn’t lock the month; an approved run does', async () => {
    const s = await createStaff();
    await confirmRules();
    const run = (await admin.post('/api/payroll/runs', { month: '2030-01' })).body.run;
    expect(await isMonthLocked(s._id, new Date('2030-01-10'))).toBe(false);
    // A penalty added while it's a draft is picked up on recalculation
    await handleSalaryDeduction(s._id, new Date('2030-01-09'), 500, 'Late arrival');
    await admin.post(`/api/payroll/runs/${run._id}/recalculate`).expect(200);
    expect(line((await slipOf(s._id)).deductions, 'penalty')).toBe(500);
    await PayrollRun.updateOne(
      { _id: run._id },
      { submittedBy: { name: 'Someone else' }, status: 'review' },
    );
    await admin.post(`/api/payroll/runs/${run._id}/approve`).expect(200);
    expect(await isMonthLocked(s._id, new Date('2030-01-10'))).toBe(true);
  });

  it('includes approved overtime when the rules switch it on', async () => {
    const s = await createStaff({ salary: 184_000 });
    await Attendance.create({
      staff: s._id,
      date: new Date('2030-01-07T00:00:00Z'),
      status: 'present',
      overtimeMinutes: 120,
      overtimeStatus: 'approved',
    });
    await Attendance.create({
      staff: s._id,
      date: new Date('2030-01-08T00:00:00Z'),
      status: 'present',
      overtimeMinutes: 60,
      overtimeStatus: 'pending',
    });
    await listConfigs();
    await PayrollConfig.updateMany({}, { 'overtime.enabled': true });
    await admin.post('/api/payroll/runs', { month: '2030-01' }).expect(201);
    // 184,000 / (23 days × 8 h) = ₦1,000 an hour; 2 approved hours × 1.5
    expect(line((await slipOf(s._id)).earnings, 'overtime')).toBe(3_000);
  });
});

describe('payslips, exports and reports [3.4]', () => {
  const approvedRun = async () => {
    const s = await createStaff({ salary: 300_000, name: 'Chidi Obi' });
    await EmployeeProfile.create({
      staff: s._id,
      bank: {
        bankName: 'GTBank',
        accountName: 'Chidi Obi',
        accountNumber: encryptValue('0123456789'),
      },
      pension: { pfa: 'Stanbic IBTC Pension', rsaPin: encryptValue('PEN100200300400') },
      taxId: encryptValue('23456789-0001'),
    });
    await confirmRules();
    const run = (await admin.post('/api/payroll/runs', { month: '2030-01' })).body.run;
    await PayrollRun.updateOne(
      { _id: run._id },
      { submittedBy: { name: 'Someone else' }, status: 'review' },
    );
    await admin.post(`/api/payroll/runs/${run._id}/approve`).expect(200);
    return { s, run };
  };

  it('staff see only final payslips and can download them as PDF', async () => {
    const s = await createStaff();
    const other = await createStaff();
    const run = (await admin.post('/api/payroll/runs', { month: '2030-01' })).body.run;
    expect((await as(s).get('/api/payroll/me')).body.payrolls).toHaveLength(0);
    const slipId = String((await slipOf(s._id))._id);
    expect((await as(s).get(`/api/payroll/payslips/${slipId}/pdf`)).status).toBe(404);

    await confirmRules();
    await PayrollRun.updateOne(
      { _id: run._id },
      { submittedBy: { name: 'Someone else' }, status: 'review' },
    );
    await admin.post(`/api/payroll/runs/${run._id}/approve`).expect(200);
    expect((await as(s).get('/api/payroll/me')).body.payrolls).toHaveLength(1);
    const pdf = await as(s).get(`/api/payroll/payslips/${slipId}/pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(pdf.body).subarray(0, 4).toString()).toBe('%PDF');
    expect((await as(other).get(`/api/payroll/payslips/${slipId}/pdf`)).status).toBe(404);
  });

  it('bank schedule has full account numbers, needs sensitive access and is audited', async () => {
    const { run } = await approvedRun();
    const hr = await createStaff({ adminRole: 'hr_admin' });
    expect(
      (await as(hr).get(`/api/payroll/runs/${run._id}/bank-schedule?format=csv`)).status,
    ).toBe(403);
    const csv = await admin
      .get(`/api/payroll/runs/${run._id}/bank-schedule?format=csv`)
      .buffer(true)
      .parse((r, cb) => {
        let d = '';
        r.on('data', (c: Buffer) => (d += c.toString('utf8')));
        r.on('end', () => cb(null, d));
      });
    expect(csv.status).toBe(200);
    expect(csv.body as string).toContain('0123456789');
    expect(csv.body as string).toContain('Salary January 2030');
    expect(await AuditLog.countDocuments({ action: 'payroll.bank_export' })).toBe(1);
  });

  it('statutory schedules mask identifiers in the report and group pension by PFA', async () => {
    const { run } = await approvedRun();
    const r = await admin.get(`/api/payroll/runs/${run._id}/report`);
    expect(r.body.byDepartment[0]).toMatchObject({
      department: 'No department',
      headcount: 1,
      gross: 300_000,
    });
    expect(r.body.statutory.paye.rows[0].tin).toBe('•••• 0001');
    expect(r.body.statutory.pension.byPfa[0]).toMatchObject({
      pfa: 'Stanbic IBTC Pension',
      employee: 24_000,
      employer: 30_000,
    });
    const xlsx = await admin.get(`/api/payroll/runs/${run._id}/statutory.xlsx`);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
  });
});

describe('salary structure [3.4]', () => {
  it('sets gross from the structure, blocks a plain salary edit, and scales with a salary change', async () => {
    const s = await createStaff({ salary: 100_000 });
    const put = await request(app)
      .put(`/api/payroll/structure/${s._id}`)
      .set('Cookie', adminCookie())
      .send({
        basic: 150_000,
        housing: 90_000,
        transport: 50_000,
        allowances: [{ name: 'Data', amount: 10_000 }],
        annualRent: 600_000,
      });
    expect(put.status).toBe(200);
    expect((await Staff.findById(s._id))!.salary).toBe(300_000);

    const edit = await request(app)
      .put(`/api/admin/update-staff/${s._id}`)
      .set('Cookie', adminCookie())
      .send({ salary: 400_000 });
    expect(edit.status).toBe(400);

    await admin
      .post(`/api/people/${s._id}/events`, { type: 'salary_change', salary: 360_000 })
      .expect(201);
    const after = (await Staff.findById(s._id).lean())!;
    expect(after.salary).toBe(360_000);
    expect(after.pay).toMatchObject({
      basic: 180_000,
      housing: 108_000,
      transport: 60_000,
      annualRent: 600_000,
    });
    expect(after.pay!.allowances[0].amount).toBe(12_000);
  });

  it('staff can’t read anyone’s structure', async () => {
    const s = await createStaff();
    expect((await as(s).get(`/api/payroll/structure/${s._id}`)).status).toBe(403);
  });
});

describe('deductions bookkeeping [BUG-04][BUG-05]', () => {
  it('deducts once per staff/day/reason and never on weekends', async () => {
    const s = await createStaff();
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(s._id, new Date('2030-01-05'), 500, 'Late arrival'); // Sat
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(1);
  });

  it('no longer mutates the legacy Staff.deductions counter', async () => {
    const s = await createStaff({ deductions: 0 });
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await admin.post('/api/payroll/runs', { month: '2030-01' }).expect(201);
    expect((await Staff.findById(s._id))!.deductions).toBe(0);
  });
});

describe('GET /payroll/me/deductions', () => {
  it("returns only the caller's deductions for the month", async () => {
    const a = await createStaff();
    const b = await createStaff();
    await handleSalaryDeduction(a._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(b._id, new Date('2030-01-07'), 500, 'Late arrival');
    const res = await as(a).get('/api/payroll/me/deductions?month=2030-01');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(500);
    expect(res.body.items).toHaveLength(1);
  });
});
