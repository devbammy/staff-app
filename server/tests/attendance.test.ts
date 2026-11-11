import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Attendance from '../models/Attendance.js';
import Leave from '../models/Leave.js';
import SalaryHistory from '../models/SalaryHistory.js';
import { DEFAULT_SETTINGS } from '../services/settingsService.js';
import { runAutoAbsent } from '../utils/autoAbsentJob.js';
import { createStaff, staffCookie } from './helpers.js';

const HQ = DEFAULT_SETTINGS.offices[0];
const AT_OFFICE = { lat: HQ.lat, lng: HQ.lng, accuracy: 10 };

// Monday 2030-01-07; Lagos = UTC+1
const lagos = (hhmm, day = '2030-01-07') => new Date(`${day}T${hhmm}:00+01:00`);

const setNow = (date) => vi.setSystemTime(date);

beforeEach(() => {
  // Fake only Date so the Mongo driver's timers keep working
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

// Staff must exist before the clock-in window closes to be "expected"
const newStaff = async () => {
  setNow(lagos('07:00'));
  return createStaff();
};

const clockIn = (staff, body: object = AT_OFFICE) =>
  request(app)
    .post('/api/attendance/clock-in')
    .set('Cookie', staffCookie(staff))
    .send(body);

describe('clock-in window [BUG-01][BUG-02][BUG-09]', () => {
  it('requires a location', async () => {
    const s = await newStaff();
    setNow(lagos('08:45'));
    const res = await clockIn(s, {});
    expect(res.status).toBe(400);
  });

  it('refuses clock-in before opening', async () => {
    const s = await newStaff();
    setNow(lagos('08:10'));
    expect((await clockIn(s)).status).toBe(400);
  });

  it('records on-time arrivals as present with no deduction', async () => {
    const s = await newStaff();
    setNow(lagos('09:00'));
    const res = await clockIn(s);
    expect(res.status).toBe(201);
    expect(res.body.attendance.status).toBe('present');
    expect(await SalaryHistory.countDocuments()).toBe(0);
  });

  it('records arrivals from 09:15 as late with one deduction', async () => {
    const s = await newStaff();
    setNow(lagos('09:20'));
    const res = await clockIn(s);
    expect(res.status).toBe(201);
    expect(res.body.attendance.status).toBe('late');

    const deductions = await SalaryHistory.find({ staff: s._id });
    expect(deductions).toHaveLength(1);
    expect(deductions[0].amount).toBe(500);
  });

  it('refuses clock-in at or after 09:30, matching the UI window', async () => {
    const s = await newStaff();
    setNow(lagos('09:30'));
    expect((await clockIn(s)).status).toBe(400);

    const today = await request(app)
      .get('/api/attendance/today')
      .set('Cookie', staffCookie(s));
    expect(today.body.canClockIn).toBe(false);
  });

  it('reports canClockIn inside the window', async () => {
    const s = await newStaff();
    setNow(lagos('09:10'));
    const today = await request(app)
      .get('/api/attendance/today')
      .set('Cookie', staffCookie(s));
    expect(today.body.canClockIn).toBe(true);
  });

  it('stores the location on the record', async () => {
    const s = await newStaff();
    setNow(lagos('08:45'));
    await clockIn(s);
    const rec = await Attendance.findOne({ staff: s._id }).lean();
    expect(rec.location.lat).toBe(AT_OFFICE.lat);
    expect(rec.isLocationValid).toBe(true);
  });

  it('rejects a location outside the geofence', async () => {
    const s = await newStaff();
    setNow(lagos('08:45'));
    const res = await clockIn(s, { lat: 6.5244, lng: 3.3792 }); // Lagos island
    expect(res.status).toBe(403);
  });
});

describe('GET /attendance/policy', () => {
  it("returns today's window as instants plus the HH:MM times", async () => {
    const s = await newStaff();
    setNow(lagos('08:00'));
    const res = await request(app)
      .get('/api/attendance/policy')
      .set('Cookie', staffCookie(s));
    expect(res.status).toBe(200);
    expect(res.body.workDate).toBe('2030-01-07');
    expect(res.body.window.lateAt).toBe('2030-01-07T08:15:00.000Z'); // 09:15 Lagos
    expect(res.body.window.absentAt).toBe('2030-01-07T09:00:00.000Z'); // 10:00 Lagos
    expect(res.body.times.clockInCloses).toBe('09:30');
    expect(res.body.leave.maxBackdateDays).toBe(14);
  });
});

describe('getMyAttendance [BUG-21]', () => {
  it('returns 200 with an empty list', async () => {
    const s = await newStaff();
    const res = await request(app)
      .get('/api/attendance/my-attendance')
      .set('Cookie', staffCookie(s));
    expect(res.status).toBe(200);
    expect(res.body.attendances).toEqual([]);
  });
});

describe('runAutoAbsent [BUG-03][BUG-20]', () => {
  it('marks no-shows absent, on-leave staff as leave, and skips clocked-in staff', async () => {
    const present = await newStaff();
    const absent = await newStaff();
    const onLeave = await newStaff();
    await createStaff({ role: 'admin' });
    await createStaff({ status: 'terminated' });

    await Leave.create({
      staff: onLeave._id,
      leaveType: 'sick leave',
      startDate: new Date('2030-01-07'),
      endDate: new Date('2030-01-08'),
      status: 'approved',
    });

    setNow(lagos('08:45'));
    await clockIn(present);

    setNow(lagos('10:00'));
    const summary = await runAutoAbsent(new Date());
    expect(summary).toMatchObject({ absent: 1, leave: 1, skipped: 1, failed: 0 });

    const statusOf = async (s) => (await Attendance.findOne({ staff: s._id })).status;
    expect(await statusOf(present)).toBe('present');
    expect(await statusOf(absent)).toBe('absent');
    expect(await statusOf(onLeave)).toBe('leave');

    expect(await SalaryHistory.countDocuments({ staff: absent._id })).toBe(1);
    expect(await SalaryHistory.countDocuments({ staff: onLeave._id })).toBe(0);
  });

  it('is idempotent', async () => {
    const s = await newStaff();
    setNow(lagos('10:00'));
    await runAutoAbsent(new Date());
    await runAutoAbsent(new Date());
    expect(await SalaryHistory.countDocuments({ staff: s._id })).toBe(1);
    expect(await Attendance.countDocuments({ staff: s._id })).toBe(1);
  });

  it('ignores staff created after the clock-in window closed', async () => {
    setNow(lagos('09:45'));
    const lateHire = await createStaff();
    setNow(lagos('10:00'));
    await runAutoAbsent(new Date());
    expect(await Attendance.countDocuments({ staff: lateHire._id })).toBe(0);
  });

  it('does nothing on weekends', async () => {
    await newStaff();
    const saturday = lagos('10:00', '2030-01-05');
    setNow(saturday);
    const summary = await runAutoAbsent(saturday);
    expect(summary.absent).toBe(0);
  });
});
