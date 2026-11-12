import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Attendance from '../models/Attendance.js';
import Leave from '../models/Leave.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import { runAutoAbsent } from '../utils/autoAbsentJob.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const lagos = (day, hhmm = '12:00') => new Date(`${day}T${hhmm}:00+01:00`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(lagos('2030-01-06')); // Sunday, before the test week
});
afterEach(() => vi.useRealTimers());

const apply = (staff, body) =>
  request(app)
    .post('/api/leave/apply')
    .set('Cookie', staffCookie(staff))
    .send({ reason: 'x', ...body });

const decide = (id, status) =>
  request(app)
    .put(`/api/leave/${id}/status`)
    .set('Cookie', adminCookie())
    .send({ status });

describe('leave application rules [BUG-13]', () => {
  it('blocks backdated casual leave but allows recent sick leave', async () => {
    const s = await createStaff();
    vi.setSystemTime(lagos('2030-01-10'));

    const casual = await apply(s, {
      leaveType: 'casual leave',
      startDate: '2030-01-08',
      endDate: '2030-01-08',
    });
    expect(casual.status).toBe(400);

    const sick = await apply(s, {
      leaveType: 'sick leave',
      startDate: '2030-01-08',
      endDate: '2030-01-09',
    });
    expect(sick.status).toBe(201);
  });

  it('caps sick-leave backdating at 14 days', async () => {
    const s = await createStaff();
    vi.setSystemTime(lagos('2030-01-31'));
    const res = await apply(s, {
      leaveType: 'sick leave',
      startDate: '2030-01-07',
      endDate: '2030-01-08',
    });
    expect(res.status).toBe(400);
  });

  it('rejects bad types, bad dates and reversed ranges', async () => {
    const s = await createStaff();
    const bad = [
      { leaveType: 'holiday', startDate: '2030-01-07', endDate: '2030-01-07' },
      { leaveType: 'sick leave', startDate: '2030-02-30', endDate: '2030-03-01' },
      { leaveType: 'sick leave', startDate: '2030-01-09', endDate: '2030-01-07' },
    ];
    for (const body of bad) expect((await apply(s, body)).status).toBe(400);
  });
});

describe('approving leave reconciles past absences [BUG-12]', () => {
  const absentMonTue = async (s) => {
    vi.setSystemTime(lagos('2030-01-07', '10:00'));
    await runAutoAbsent(new Date());
    vi.setSystemTime(lagos('2030-01-08', '10:00'));
    await runAutoAbsent(new Date());
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(2);
  };

  it('converts absences to leave, reverses penalties, records the reviewer', async () => {
    const s = await createStaff();
    await absentMonTue(s);
    // A late penalty on Wednesday must survive
    await handleSalaryDeduction(s._id, new Date('2030-01-09'), 500, 'Late arrival');

    vi.setSystemTime(lagos('2030-01-09'));
    // Two days: longer sick leave needs a sick note [3.3]
    const { body } = await apply(s, {
      leaveType: 'sick leave',
      startDate: '2030-01-07',
      endDate: '2030-01-08',
    });

    const res = await decide(body.leave._id, 'approved');
    expect(res.status).toBe(200);
    expect(res.body.leave.reconciliation).toMatchObject({
      daysConvertedToLeave: 2,
      deductionsReversed: 2,
      amountReversed: 1000,
    });
    expect(res.body.leave.reviewedByEmail).toBe(process.env.ADMIN_EMAIL);

    const statuses = (await Attendance.find({ staff: s._id })).map((a) => a.status);
    expect(statuses).toEqual(['leave', 'leave']);
    const left = await SalaryHistory.find({ staff: s._id });
    expect(left.map((d) => d.reason)).toEqual(['Late arrival']);
  });

  it('leaves months with generated payroll untouched and reports them', async () => {
    const s = await createStaff();
    await absentMonTue(s);
    await Payroll.create({ staff: s._id, month: '2030-01', baseSalary: 1, netSalary: 1 });

    vi.setSystemTime(lagos('2030-01-09'));
    const { body } = await apply(s, {
      leaveType: 'sick leave',
      startDate: '2030-01-07',
      endDate: '2030-01-08',
    });
    const res = await decide(body.leave._id, 'approved');
    expect(res.body.leave.reconciliation.lockedMonths).toEqual(['2030-01']);
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(2);
  });

  it('decisions are final', async () => {
    const s = await createStaff();
    const leave = await Leave.create({
      staff: s._id,
      leaveType: 'annual leave',
      startDate: new Date('2030-02-04'),
      endDate: new Date('2030-02-05'),
    });
    expect((await decide(leave._id, 'rejected')).status).toBe(200);
    expect((await decide(leave._id, 'approved')).status).toBe(400);
  });
});
