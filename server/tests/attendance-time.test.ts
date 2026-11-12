import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Attendance from '../models/Attendance.js';
import AuditLog from '../models/AuditLog.js';
import Department from '../models/Department.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { DEFAULT_SETTINGS, updateSettings } from '../services/settingsService.js';
import { easterSunday } from '../services/holidayService.js';
import { autoAbsentTick, runAutoAbsent } from '../utils/autoAbsentJob.js';
import { runWeekendMark } from '../cronJobs/autoWeekendMark.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const HQ = DEFAULT_SETTINGS.offices[0];
const AT_OFFICE = { lat: HQ.lat, lng: HQ.lng, accuracy: 10 };

// Monday 2030-01-07 (Lagos = UTC+1). Saturday is 2030-01-05.
const lagos = (hhmm: string, day = '2030-01-07') => new Date(`${day}T${hhmm}:00+01:00`);
const setNow = (date: Date) => vi.setSystemTime(date);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow(lagos('07:00', '2030-01-01'));
});
afterEach(() => vi.useRealTimers());

const clockIn = (staff: { _id: unknown }, body: object = AT_OFFICE, ip?: string) => {
  const r = request(app)
    .post('/api/attendance/clock-in')
    .set('Cookie', staffCookie(staff));
  if (ip) r.set('X-Forwarded-For', ip);
  return r.send(body);
};
const clockOut = (staff: { _id: unknown }) =>
  request(app)
    .post('/api/attendance/clock-out')
    .set('Cookie', staffCookie(staff))
    .send({});
const admin = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string) =>
  request(app)[method](url).set('Cookie', adminCookie());

const WEEK_SAT = ['off', 'office', 'office', 'office', 'office', 'office', 'office'];
const schedule = (over: Record<string, unknown> = {}) => ({
  name: 'Shift',
  clockInOpens: '08:30',
  lateAfter: '09:15',
  clockInCloses: '09:30',
  absentJobAt: '10:00',
  endsAt: '17:00',
  week: ['off', 'office', 'office', 'office', 'office', 'office', 'off'],
  ...over,
});
const addSchedule = async (over: Record<string, unknown> = {}) =>
  (await admin('post', '/api/attendance/schedules').send(schedule(over)).expect(201)).body
    .schedule._id as string;
const assign = (target: 'staff' | 'department', id: unknown, scheduleId: string | null) =>
  admin('put', '/api/attendance/schedules/assign')
    .send({ target, id: String(id), scheduleId })
    .expect(200);

const teamOf = async () => {
  const lead = await createStaff({ role: 'manager' });
  const person = await createStaff();
  const dept = await Department.create({
    name: 'Ops',
    teamLead: lead._id,
    members: [lead._id, person._id],
  });
  await Staff.updateMany(
    { _id: { $in: [lead._id, person._id] } },
    { department: dept._id },
  );
  return { lead, person, dept };
};

describe('work schedules [3.2]', () => {
  it('remote days need no location and are recorded as remote', async () => {
    const s = await createStaff();
    await assign(
      'staff',
      s._id,
      await addSchedule({
        week: ['off', 'remote', 'office', 'office', 'office', 'office', 'off'],
      }),
    );
    setNow(lagos('09:00'));
    const res = await clockIn(s, {});
    expect(res.status).toBe(201);
    expect(res.body.attendance.mode).toBe('remote');

    const policy = await request(app)
      .get('/api/attendance/policy')
      .set('Cookie', staffCookie(s));
    expect(policy.body.day).toMatchObject({
      kind: 'work',
      mode: 'remote',
      schedule: 'Shift',
    });
    expect(policy.body.clockIn.needsLocation).toBe(false);
  });

  it('a Saturday shift is a working day only for the people on it', async () => {
    const shift = await createStaff();
    const usual = await createStaff();
    const { dept } = await teamOf();
    await Staff.updateOne({ _id: shift._id }, { department: dept._id });
    // Department schedule applies to members without their own
    await assign('department', dept._id, await addSchedule({ week: WEEK_SAT }));

    setNow(lagos('11:00', '2030-01-05'));
    await runAutoAbsent(new Date());
    expect((await Attendance.findOne({ staff: shift._id }))?.status).toBe('absent');
    expect(await Attendance.exists({ staff: usual._id })).toBeNull();
    // Rest day for the usual week: clock-in just records it
    const res = await clockIn(usual);
    expect(res.status).toBe(200);
    expect(res.body.state.status).toBe('weekend');
    // And the penalty applied to the Saturday worker
    expect(await SalaryHistory.countDocuments({ staff: shift._id })).toBe(1);
  });

  it('each schedule is checked for absence at its own time', async () => {
    const early = await createStaff();
    const late = await createStaff();
    const lateNoShow = await createStaff();
    const afternoon = await addSchedule({
      name: 'Afternoon',
      clockInOpens: '12:00',
      lateAfter: '12:30',
      clockInCloses: '13:00',
      absentJobAt: '13:30',
      endsAt: '20:00',
    });
    await assign('staff', late._id, afternoon);
    await assign('staff', lateNoShow._id, afternoon);
    setNow(lagos('10:30'));
    expect((await autoAbsentTick(new Date())).ran).toBe(true);
    expect((await Attendance.findOne({ staff: early._id }))?.status).toBe('absent');
    expect(await Attendance.exists({ staff: late._id })).toBeNull();
    expect(await Attendance.exists({ staff: lateNoShow._id })).toBeNull();
    // Morning group already done; afternoon not due yet
    expect((await autoAbsentTick(new Date())).ran).toBe(false);

    setNow(lagos('12:10'));
    expect((await clockIn(late)).status).toBe(201);
    setNow(lagos('13:45'));
    expect((await autoAbsentTick(new Date())).ran).toBe(true);
    expect((await Attendance.findOne({ staff: late._id }))?.status).toBe('present');
    expect((await Attendance.findOne({ staff: lateNoShow._id }))?.status).toBe('absent');
    expect((await Attendance.findOne({ staff: early._id }))?.status).toBe('absent');
  });

  it('validates schedule times and won’t remove one in use', async () => {
    const bad = await admin('post', '/api/attendance/schedules').send(
      schedule({ endsAt: '09:00' }),
    );
    expect(bad.status).toBe(400);
    const s = await createStaff();
    const id = await addSchedule();
    await assign('staff', s._id, id);
    expect((await admin('post', `/api/attendance/schedules/${id}/archive`)).status).toBe(
      400,
    );
  });
});

describe('public holidays [3.2]', () => {
  it('knows Nigeria’s Easter dates and seeds a year once', async () => {
    expect(easterSunday(2030).toISOString().slice(0, 10)).toBe('2030-04-21');
    expect(easterSunday(2026).toISOString().slice(0, 10)).toBe('2026-04-05');
    const first = await admin('post', '/api/attendance/holidays/seed').send({
      year: 2030,
    });
    expect(first.body.added).toContain('Good Friday');
    const again = await admin('post', '/api/attendance/holidays/seed').send({
      year: 2030,
    });
    expect(again.body.added).toEqual([]);
    const list = await request(app)
      .get('/api/attendance/holidays?year=2030')
      .set('Cookie', staffCookie(await createStaff()));
    expect(
      list.body.holidays.map((h: { date: string }) => h.date.slice(0, 10)),
    ).toContain('2030-04-19');
  });

  it('no clock-in, no absence and a holiday mark on the day', async () => {
    const s = await createStaff();
    await admin('post', '/api/attendance/holidays')
      .send({ date: '2030-01-07', name: 'Company day off' })
      .expect(201);
    setNow(lagos('09:00'));
    const res = await clockIn(s);
    expect(res.body.message).toMatch(/Company day off/);
    expect(res.body.state.status).toBe('holiday');
    setNow(lagos('11:00'));
    await runAutoAbsent(new Date());
    expect(await SalaryHistory.countDocuments()).toBe(0);
    const other = await createStaff({ createdAt: lagos('07:00', '2030-01-01') });
    await runWeekendMark(new Date());
    expect((await Attendance.findOne({ staff: other._id }))?.status).toBe('holiday');
  });

  it('a holiday added afterwards clears that day’s absences and penalties', async () => {
    const s = await createStaff();
    setNow(lagos('11:00'));
    await runAutoAbsent(new Date());
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(1);

    setNow(lagos('09:00', '2030-01-08'));
    const res = await admin('post', '/api/attendance/holidays').send({
      date: '2030-01-07',
      name: 'Emergency closure',
    });
    expect(res.status).toBe(201);
    expect((await Attendance.findOne({ staff: s._id }))?.status).toBe('holiday');
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'deduction.reverse' })).toBe(1);
  });
});

describe('proof of presence [3.2][SEC-12]', () => {
  it('office network method: allow-listed IP needed, location not required', async () => {
    await updateSettings(
      { clockIn: { method: 'network', networks: ['102.89.1.0/24'] } },
      null,
    );
    const s = await createStaff();
    setNow(lagos('09:00'));
    expect((await clockIn(s, {}, '41.58.2.2')).status).toBe(403);
    const ok = await clockIn(s, {}, '102.89.1.10');
    expect(ok.status).toBe(201);
    expect(ok.body.attendance.mode).toBe('office');
  });

  it('location or network: either one is enough', async () => {
    await updateSettings(
      { clockIn: { method: 'location_or_network', networks: ['102.89.1.10'] } },
      null,
    );
    const a = await createStaff();
    const b = await createStaff();
    setNow(lagos('09:00'));
    expect((await clockIn(a, AT_OFFICE, '41.58.2.2')).status).toBe(201);
    expect((await clockIn(b, {}, '102.89.1.10')).status).toBe(201);
  });

  it('a reception kiosk code counts as being at the office, briefly', async () => {
    const s = await createStaff();
    const created = await admin('post', '/api/attendance/kiosks').send({
      name: 'Reception',
    });
    expect(created.status).toBe(201);
    const token = created.body.token as string;

    setNow(lagos('09:00'));
    const code = await request(app).get('/api/kiosk/code').set('X-Kiosk-Token', token);
    expect(code.status).toBe(200);
    expect((await clockIn(s, { kiosk: 'abc' })).status).toBe(400);

    // Still valid within the next step, expired after that
    setNow(new Date(lagos('09:00').getTime() + 40_000));
    const res = await clockIn(s, { kiosk: code.body.code });
    expect(res.status).toBe(201);
    expect(res.body.attendance.mode).toBe('kiosk');

    const other = await createStaff({ createdAt: lagos('07:00', '2030-01-01') });
    setNow(new Date(lagos('09:00').getTime() + 120_000));
    expect((await clockIn(other, { kiosk: code.body.code })).body.message).toMatch(
      /expired/,
    );

    await admin('post', `/api/attendance/kiosks/${created.body.kiosk._id}/revoke`).expect(
      200,
    );
    expect(
      (await request(app).get('/api/kiosk/code').set('X-Kiosk-Token', token)).status,
    ).toBe(401);
  });
});

describe('clock-out, missed clock-outs and overtime [3.2]', () => {
  it('closes a forgotten day at its scheduled end and flags it', async () => {
    const s = await createStaff();
    setNow(lagos('09:00'));
    await clockIn(s).expect(201);
    setNow(lagos('08:00', '2030-01-08'));
    await autoAbsentTick(new Date());
    const day = await Attendance.findOne({
      staff: s._id,
      date: new Date('2030-01-07T00:00:00Z'),
    });
    expect(day).toMatchObject({
      autoClockedOut: true,
      workedHours: 8,
      overtimeMinutes: 0,
    });
    expect(day!.clockOutTime!.toISOString()).toBe('2030-01-07T16:00:00.000Z');
  });

  it('records overtime past the end of the day for the team lead to approve', async () => {
    const { lead, person } = await teamOf();
    const outsider = await createStaff({ role: 'manager' });
    setNow(lagos('09:00'));
    await clockIn(person).expect(201);
    setNow(lagos('18:10'));
    const out = await clockOut(person);
    expect(out.body.attendance).toMatchObject({
      overtimeMinutes: 70,
      overtimeStatus: 'pending',
    });

    const list = await request(app)
      .get('/api/attendance/overtime')
      .set('Cookie', staffCookie(lead));
    expect(list.body.overtime).toHaveLength(1);
    const id = list.body.overtime[0]._id;
    const denied = await request(app)
      .post(`/api/attendance/overtime/${id}/decision`)
      .set('Cookie', staffCookie(outsider))
      .send({ decision: 'approved' });
    expect(denied.status).toBe(403);
    await request(app)
      .post(`/api/attendance/overtime/${id}/decision`)
      .set('Cookie', staffCookie(lead))
      .send({ decision: 'approved' })
      .expect(200);
    expect((await Attendance.findById(id))?.overtimeStatus).toBe('approved');
  });

  it('small overruns below the threshold aren’t overtime', async () => {
    const s = await createStaff();
    setNow(lagos('09:00'));
    await clockIn(s).expect(201);
    setNow(lagos('17:20'));
    expect((await clockOut(s)).body.attendance.overtimeMinutes).toBe(0);
  });
});

describe('attendance corrections [3.2]', () => {
  const ask = (staff: { _id: unknown }, body: object) =>
    request(app)
      .post('/api/attendance/corrections')
      .set('Cookie', staffCookie(staff))
      .send(body);
  const decide = (who: { _id: unknown }, id: string, decision: string) =>
    request(app)
      .post(`/api/attendance/corrections/${id}/decision`)
      .set('Cookie', staffCookie(who))
      .send({ decision });

  it('an approved fix turns an absence into presence and reverses the penalty', async () => {
    const { lead, person } = await teamOf();
    setNow(lagos('11:00'));
    await runAutoAbsent(new Date());
    expect(await SalaryHistory.countDocuments({ staff: person._id })).toBe(1);

    setNow(lagos('09:00', '2030-01-08'));
    const req = await ask(person, {
      date: '2030-01-07',
      clockIn: '08:50',
      clockOut: '17:00',
      reason: 'Phone died at the gate',
    });
    expect(req.status).toBe(201);
    expect(
      (
        await ask(person, {
          date: '2030-01-07',
          clockIn: '08:55',
          reason: 'Again please',
        })
      ).status,
    ).toBe(409);
    // Can't approve your own
    expect((await decide(person, req.body.correction._id, 'approved')).status).toBe(403);

    await decide(lead, req.body.correction._id, 'approved').expect(200);
    const day = await Attendance.findOne({
      staff: person._id,
      date: new Date('2030-01-07T00:00:00Z'),
    });
    expect(day).toMatchObject({ status: 'present', corrected: true, workedHours: 8.17 });
    expect(await SalaryHistory.countDocuments({ staff: person._id })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'attendance.correct' })).toBe(1);
  });

  it('a late correction adds the late penalty once', async () => {
    const { lead, person } = await teamOf();
    setNow(lagos('11:00'));
    await runAutoAbsent(new Date());
    setNow(lagos('09:00', '2030-01-08'));
    const req = await ask(person, {
      date: '2030-01-07',
      clockIn: '09:20',
      reason: 'Traffic on the bridge',
    });
    await decide(lead, req.body.correction._id, 'approved').expect(200);
    const rows = await SalaryHistory.find({ staff: person._id }).lean();
    expect(rows.map((r) => r.reason)).toEqual(['Late arrival']);
  });

  it('refuses days in a month whose payroll is done, rest days and future days', async () => {
    const s = await createStaff();
    setNow(lagos('09:00', '2030-01-08'));
    await Payroll.create({ staff: s._id, month: '2030-01', baseSalary: 1, netSalary: 1 });
    expect(
      (
        await ask(s, {
          date: '2030-01-07',
          clockIn: '09:00',
          reason: 'Forgot to clock in',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await ask(s, {
          date: '2030-01-05',
          clockIn: '09:00',
          reason: 'Forgot to clock in',
        })
      ).body.message,
    ).toMatch(/rest day/);
    expect(
      (
        await ask(s, {
          date: '2030-01-09',
          clockIn: '09:00',
          reason: 'Forgot to clock in',
        })
      ).status,
    ).toBe(400);
  });
});

describe('timesheets [3.2]', () => {
  it('contract staff log a week, prefilled from clock-ins, and the lead approves', async () => {
    const { lead, person } = await teamOf();
    await Staff.updateOne({ _id: person._id }, { employmentType: 'contract' });
    setNow(lagos('09:00'));
    await clockIn(person).expect(201);
    setNow(lagos('15:00'));
    await clockOut(person).expect(200);

    setNow(lagos('18:00', '2030-01-09'));
    const mine = await request(app)
      .get('/api/timesheets/mine?week=2030-01-08')
      .set('Cookie', staffCookie(person));
    expect(mine.body.timesheet).toMatchObject({ status: 'new', totalHours: 6 });
    expect(mine.body.timesheet.weekStart.slice(0, 10)).toBe('2030-01-07');

    const save = await request(app)
      .put('/api/timesheets/mine')
      .set('Cookie', staffCookie(person))
      .send({
        weekStart: '2030-01-07',
        entries: [
          { date: '2030-01-07', hours: 6, note: 'Site visit' },
          { date: '2030-01-08', hours: 7.5 },
        ],
        submit: true,
      });
    expect(save.status).toBe(200);
    expect(save.body.timesheet).toMatchObject({ status: 'submitted', totalHours: 13.5 });

    // Future days and locked weeks are refused
    const future = await request(app)
      .put('/api/timesheets/mine')
      .set('Cookie', staffCookie(person))
      .send({ weekStart: '2030-01-07', entries: [{ date: '2030-01-11', hours: 4 }] });
    expect(future.status).toBe(400);

    const queue = await request(app)
      .get('/api/timesheets')
      .set('Cookie', staffCookie(lead));
    expect(queue.body.timesheets).toHaveLength(1);
    await request(app)
      .post(`/api/timesheets/${queue.body.timesheets[0]._id}/decision`)
      .set('Cookie', staffCookie(lead))
      .send({ decision: 'approved' })
      .expect(200);
    const summary = await request(app)
      .get('/api/attendance/approvals')
      .set('Cookie', staffCookie(lead));
    expect(summary.body).toMatchObject({ corrections: 0, overtime: 0, timesheets: 0 });
  });

  it('full-time staff don’t use timesheets', async () => {
    const s = await createStaff({ employmentType: 'full_time' });
    const res = await request(app)
      .get('/api/timesheets/mine')
      .set('Cookie', staffCookie(s));
    expect(res.status).toBe(403);
  });
});
