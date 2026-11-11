import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import AuditLog from '../models/AuditLog.js';
import JobRun from '../models/JobRun.js';
import SalaryHistory from '../models/SalaryHistory.js';
import { runOnce } from '../lib/jobs.js';
import { autoAbsentTick } from '../utils/autoAbsentJob.js';
import { weekendTick } from '../cronJobs/autoWeekendMark.js';
import { DEFAULT_SETTINGS } from '../services/settingsService.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const lagos = (hhmm: string, day = '2030-01-07') => new Date(`${day}T${hhmm}:00+01:00`);
const put = (body: object) =>
  request(app).put('/api/admin/settings').set('Cookie', adminCookie()).send(body);

describe('HR settings', () => {
  it('returns defaults until something is saved', async () => {
    const res = await request(app)
      .get('/api/admin/settings')
      .set('Cookie', adminCookie());
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('saves a section, validates ordering, and audits the change', async () => {
    const attendance = { ...DEFAULT_SETTINGS.attendance, lateAfter: '09:00' };
    expect((await put({ attendance })).status).toBe(200);

    const bad = await put({
      attendance: { ...DEFAULT_SETTINGS.attendance, lateAfter: '08:00' }, // before opening
    });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/lateAfter/);

    const audit = await AuditLog.findOne({ action: 'settings.update' }).lean();
    expect(audit.before.attendance.lateAfter).toBe('09:15');
    expect(audit.after.attendance.lateAfter).toBe('09:00');
  });

  it('requires at least one office', async () => {
    expect((await put({ offices: [] })).status).toBe(400);
  });

  it('finance cannot change settings', async () => {
    await createStaff({ email: 'fin3@test.local', adminRole: 'finance' });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'fin3@test.local', password: 'password123' });
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const res = await request(app)
      .put('/api/admin/settings')
      .set('Cookie', cookie)
      .send({ offices: DEFAULT_SETTINGS.offices });
    expect(res.status).toBe(403);
  });
});

describe('settings drive attendance', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('uses the configured late time and penalty', async () => {
    vi.setSystemTime(lagos('07:00'));
    const s = await createStaff();
    await put({
      attendance: {
        ...DEFAULT_SETTINGS.attendance,
        lateAfter: '08:45',
        penalties: { late: 250, absent: 500 },
      },
    }).expect(200);

    vi.setSystemTime(lagos('08:50'));
    const res = await request(app)
      .post('/api/attendance/clock-in')
      .set('Cookie', staffCookie(s))
      .send({
        lat: DEFAULT_SETTINGS.offices[0].lat,
        lng: DEFAULT_SETTINGS.offices[0].lng,
      });
    expect(res.body.attendance.status).toBe('late');
    expect((await SalaryHistory.findOne({ staff: s._id })).amount).toBe(250);
  });

  it('accepts clock-in at any configured office', async () => {
    vi.setSystemTime(lagos('07:00'));
    const s = await createStaff();
    const lagosOffice = { name: 'Lagos', lat: 6.5244, lng: 3.3792, radiusMeters: 500 };
    await put({ offices: [...DEFAULT_SETTINGS.offices, lagosOffice] }).expect(200);

    vi.setSystemTime(lagos('08:40'));
    const res = await request(app)
      .post('/api/attendance/clock-in')
      .set('Cookie', staffCookie(s))
      .send({ lat: 6.5245, lng: 3.3793 });
    expect(res.status).toBe(201);
  });
});

describe('job runner on the free tier [D3]', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('runOnce runs a (job, key) once, and retries after a failure', async () => {
    const work = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue('ok');
    await expect(runOnce('demo', 'k1', work)).rejects.toThrow('boom');
    expect(await runOnce('demo', 'k1', work)).toEqual({ ran: true, result: 'ok' });
    expect(await runOnce('demo', 'k1', work)).toEqual({
      ran: false,
      reason: 'already-done',
    });
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('takes over a run left "running" by a crashed instance', async () => {
    vi.setSystemTime(lagos('10:00'));
    await JobRun.create({
      job: 'demo',
      key: 'k2',
      status: 'running',
      startedAt: lagos('09:00'),
    });
    expect((await runOnce('demo', 'k2', async () => 1)).ran).toBe(true);
  });

  it('auto-absent waits for the configured time, then runs once (catch-up after sleep)', async () => {
    vi.setSystemTime(lagos('07:00'));
    await createStaff();

    vi.setSystemTime(lagos('09:50'));
    expect(await autoAbsentTick(new Date())).toMatchObject({
      ran: false,
      reason: 'too-early',
    });

    // The instance slept through 10:00 and wakes at 13:20: it catches up
    vi.setSystemTime(lagos('13:20'));
    expect((await autoAbsentTick(new Date())).ran).toBe(true);
    expect((await autoAbsentTick(new Date())).ran).toBe(false);
    expect(await SalaryHistory.countDocuments()).toBe(1);
  });

  it('two simultaneous ticks process the day once', async () => {
    vi.setSystemTime(lagos('07:00'));
    await createStaff();
    vi.setSystemTime(lagos('10:05'));
    const outcomes = await Promise.all([
      autoAbsentTick(new Date()),
      autoAbsentTick(new Date()),
    ]);
    expect(outcomes.filter((o) => o.ran)).toHaveLength(1);
  });

  it('weekend mark runs once per weekend day', async () => {
    await createStaff();
    const sat = lagos('12:00', '2030-01-05');
    vi.setSystemTime(sat);
    expect((await weekendTick(sat)).ran).toBe(true);
    expect((await weekendTick(sat)).ran).toBe(false);
  });
});
