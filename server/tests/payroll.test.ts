import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const generate = (staffId, month) =>
  request(app)
    .post('/api/payroll/generate')
    .set('Cookie', adminCookie())
    .send({ staffId, month });

describe('payroll deductions come from SalaryHistory by month [BUG-04][BUG-05]', () => {
  it('stores totalDeductions and only counts the requested month', async () => {
    const s = await createStaff({ salary: 100000 });

    // Two penalties in Jan, one in Feb (all weekdays)
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(
      s._id,
      new Date('2030-01-08'),
      500,
      'Absent (no clock-in)',
    );
    await handleSalaryDeduction(s._id, new Date('2030-02-04'), 500, 'Late arrival');

    const jan = await generate(s._id, '2030-01');
    expect(jan.status).toBe(201);
    expect(jan.body.payroll.totalDeductions).toBe(1000);
    expect(jan.body.payroll.netSalary).toBe(99000);
    expect(jan.body.payroll.deductionBreakdown).toHaveLength(2);

    // Generating Jan must not swallow Feb's deduction
    const feb = await generate(s._id, '2030-02');
    expect(feb.body.payroll.totalDeductions).toBe(500);
  });

  it('no longer mutates the legacy Staff.deductions counter', async () => {
    const s = await createStaff({ deductions: 0 });
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await generate(s._id, '2030-01');
    expect((await Staff.findById(s._id)).deductions).toBe(0);
  });

  it('deducts once per staff/day/reason and never on weekends', async () => {
    const s = await createStaff();
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(s._id, new Date('2030-01-05'), 500, 'Late arrival'); // Sat
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(1);
  });

  it('rejects bad months and duplicates', async () => {
    const s = await createStaff();
    expect((await generate(s._id, 'January 2030')).status).toBe(400);
    expect((await generate(s._id, '2030-01')).status).toBe(201);
    expect((await generate(s._id, '2030-01')).status).toBe(400);
    expect(await Payroll.countDocuments()).toBe(1);
  });

  it('refuses to mark a payroll paid twice', async () => {
    const s = await createStaff();
    const { body } = await generate(s._id, '2030-01');
    const pay = () =>
      request(app)
        .put(`/api/payroll/${body.payroll._id}/pay`)
        .set('Cookie', adminCookie())
        .send({ paymentMethod: 'Bank Transfer' });
    expect((await pay()).status).toBe(200);
    expect((await pay()).status).toBe(400);
  });
});

describe('GET /payroll/me/deductions', () => {
  it("returns only the caller's deductions for the month", async () => {
    const a = await createStaff();
    const b = await createStaff();
    await handleSalaryDeduction(a._id, new Date('2030-01-07'), 500, 'Late arrival');
    await handleSalaryDeduction(b._id, new Date('2030-01-07'), 500, 'Late arrival');

    const res = await request(app)
      .get('/api/payroll/me/deductions?month=2030-01')
      .set('Cookie', staffCookie(a));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(500);
    expect(res.body.items).toHaveLength(1);
  });
});
