import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const { default: app } = await import('../app.js');
const { default: Department } = await import('../models/Department.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: Attendance } = await import('../models/Attendance.js');
const { default: EmploymentEvent } = await import('../models/EmploymentEvent.js');
const { default: LeaveLedger } = await import('../models/LeaveLedger.js');
const { default: ReportSchedule } = await import('../models/ReportSchedule.js');
const { sentEmails } = await import('../lib/email.js');
const { headcountSeries, attendanceSeries, leaveUtilisation } =
  await import('../services/analyticsService.js');
const { isDue, runDueSchedules } = await import('../services/reportScheduleService.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

afterEach(() => vi.useRealTimers());

const as = (who: { _id: unknown } | 'admin') => {
  const cookie = () => (who === 'admin' ? adminCookie() : staffCookie(who));
  return {
    get: (url: string) => request(app).get(url).set('Cookie', cookie()),
    post: (url: string, body: object = {}) =>
      request(app).post(url).set('Cookie', cookie()).send(body),
  };
};
const d = (s: string) => new Date(`${s}T00:00:00Z`);
/** supertest doesn't buffer binary types it doesn't know (xlsx) */
const binary = (res: unknown, cb: (err: Error, body: unknown) => void) => {
  const stream = res as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (c: Buffer) => chunks.push(c));
  stream.on('end', () => cb(null as unknown as Error, Buffer.concat(chunks)));
};

describe('headcount and turnover [3.9]', () => {
  it('counts month-end headcount, hires and exits, including someone who left and came back', async () => {
    const a = await createStaff({ startDate: d('2029-06-01') });
    const b = await createStaff({ startDate: d('2030-02-10') }); // hired in Feb
    const c = await createStaff({ startDate: d('2029-01-01'), status: 'terminated' });
    const e = await createStaff({ startDate: d('2029-01-01') });
    await EmploymentEvent.create([
      {
        staff: c._id,
        type: 'exited',
        effectiveDate: d('2030-02-20'),
        exitReason: 'resignation',
      },
      {
        staff: e._id,
        type: 'exited',
        effectiveDate: d('2030-01-15'),
        exitReason: 'termination',
      },
      { staff: e._id, type: 'rejoined', effectiveDate: d('2030-03-01') },
    ]);
    const s = await headcountSeries(['2030-01', '2030-02', '2030-03']);
    // Jan: a, c (e left) → 2; Feb: a, b (c left) → 2; Mar: a, b, e → 3
    expect(s.map((m) => m.headcount)).toEqual([2, 2, 3]);
    expect(s.map((m) => m.hires)).toEqual([0, 1, 0]);
    expect(s.map((m) => m.exits)).toEqual([1, 1, 0]);
    expect(s[1].voluntaryExits).toBe(1);
    // Jan: 1 exit / average of 3 at the start and 2 at the end
    expect(s[0].turnover).toBe(40);
    expect([a, b].length).toBe(2);
  });
});

describe('attendance and leave [3.9]', () => {
  it('works out attendance rate and punctuality per month', async () => {
    const p = await createStaff();
    await Attendance.create([
      { staff: p._id, date: d('2030-03-03'), status: 'present' },
      { staff: p._id, date: d('2030-03-04'), status: 'present' },
      { staff: p._id, date: d('2030-03-05'), status: 'late' },
      { staff: p._id, date: d('2030-03-06'), status: 'absent' },
      { staff: p._id, date: d('2030-03-07'), status: 'leave' },
    ]);
    const [m] = await attendanceSeries(['2030-03']);
    // Attended 3 of 4 (leave not counted); on time 2 of 3
    expect(m).toMatchObject({ attendanceRate: 75, punctuality: 66.7, leave: 1 });
  });

  it('compares leave used with leave credited (usage is stored negative)', async () => {
    const p = await createStaff();
    await LeaveLedger.create([
      {
        staff: p._id,
        leaveType: 'annual leave',
        year: 2030,
        kind: 'accrual',
        days: 20,
        key: 'a1',
        date: d('2030-03-01'),
      },
      {
        staff: p._id,
        leaveType: 'annual leave',
        year: 2030,
        kind: 'carry_in',
        days: 4,
        key: 'a2',
        date: d('2030-03-01'),
      },
      {
        staff: p._id,
        leaveType: 'annual leave',
        year: 2030,
        kind: 'usage',
        days: -8,
        key: 'a3',
        date: d('2030-03-01'),
      },
      {
        staff: p._id,
        leaveType: 'annual leave',
        year: 2030,
        kind: 'reversal',
        days: 2,
        key: 'a4',
        date: d('2030-03-01'),
      },
    ]);
    expect(await leaveUtilisation(2030)).toEqual([
      { leaveType: 'annual leave', credited: 24, used: 6, utilisation: 25 },
    ]);
  });
});

describe('dashboards and access [3.9]', () => {
  const setup = async () => {
    const lead = await createStaff({ role: 'manager' });
    const member = await createStaff();
    const otherLead = await createStaff({ role: 'manager' });
    const ops = await Department.create({
      name: 'Ops',
      teamLead: lead._id,
      members: [lead._id, member._id],
    });
    const design = await Department.create({
      name: 'Design',
      teamLead: otherLead._id,
      members: [otherLead._id],
    });
    await Staff.updateMany(
      { _id: { $in: [lead._id, member._id] } },
      { department: ops._id },
    );
    return { lead, member, ops, design };
  };

  it('the HR report needs reports:read; team leads see only their department', async () => {
    const { lead, member, ops, design } = await setup();
    expect((await as(member).get('/api/analytics/hr')).status).toBe(403);
    const hr = await as('admin').get('/api/analytics/hr?months=3');
    expect(hr.status).toBe(200);
    expect(hr.body.months).toHaveLength(3);
    expect(hr.body.snapshot.headcount).toBe(3);
    expect(hr.body.payroll).toHaveLength(3); // super admin can see pay

    const mine = await as(lead).get('/api/analytics/departments');
    expect(mine.body.departments.map((x: { name: string }) => x.name)).toEqual(['Ops']);
    const dash = await as(lead).get(`/api/analytics/departments/${ops._id}`);
    expect(dash.status).toBe(200);
    expect(dash.body.people.map((p: { _id: string }) => p._id).sort()).toEqual(
      [String(lead._id), String(member._id)].sort(),
    );
    expect((await as(lead).get(`/api/analytics/departments/${design._id}`)).status).toBe(
      404,
    );
    expect((await as(member).get(`/api/analytics/departments/${ops._id}`)).status).toBe(
      404,
    );
  });

  it('exports Excel and PDF files', async () => {
    const { lead, ops } = await setup();
    const xlsx = await as('admin')
      .get('/api/analytics/hr/export?format=xlsx')
      .buffer(true)
      .parse(binary);
    expect(xlsx.status).toBe(200);
    expect(xlsx.body.subarray(0, 2).toString()).toBe('PK');
    const pdf = await as(lead)
      .get(`/api/analytics/departments/${ops._id}/export?format=pdf`)
      .buffer(true)
      .parse(binary);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('scheduled reports [3.9]', () => {
  it('only sends to people allowed to see it, on the due day, once', async () => {
    const lead = await createStaff({ role: 'manager' });
    const member = await createStaff();
    const hr = await createStaff({ adminRole: 'hr_admin' });
    const ops = await Department.create({
      name: 'Ops',
      teamLead: lead._id,
      members: [lead._id],
    });

    // A plain staff member can't receive the HR report
    const refused = await as('admin').post('/api/analytics/schedules', {
      name: 'Weekly HR',
      report: 'hr',
      frequency: 'weekly',
      weekday: 1,
      recipients: [String(member._id)],
    });
    expect(refused.status).toBe(400);
    // The team lead can receive their department's
    const ok = await as('admin').post('/api/analytics/schedules', {
      name: 'Ops weekly',
      report: 'department',
      department: String(ops._id),
      frequency: 'weekly',
      weekday: 1,
      format: 'pdf',
      recipients: [String(lead._id), String(hr._id)],
    });
    expect(ok.status).toBe(201);

    // Monday 4 March 2030, 08:00 Lagos: due; 06:00: not yet; Tuesday: not due
    expect(
      isDue({ frequency: 'weekly', weekday: 1 }, new Date('2030-03-04T08:00:00+01:00')),
    ).toBe(true);
    expect(
      isDue({ frequency: 'weekly', weekday: 1 }, new Date('2030-03-04T06:00:00+01:00')),
    ).toBe(false);
    expect(
      isDue({ frequency: 'monthly', monthDay: 4 }, new Date('2030-03-04T09:00:00+01:00')),
    ).toBe(true);

    const monday = new Date('2030-03-04T08:00:00+01:00');
    const before = sentEmails().length;
    expect(await runDueSchedules(monday)).toBe(1);
    expect(await runDueSchedules(monday)).toBe(0); // once a day
    const mails = sentEmails().slice(before);
    expect(mails.map((m) => m.to).sort()).toEqual([lead.email, hr.email].sort());
    expect(mails[0].attachments?.[0].filename).toMatch(/\.pdf$/);
    expect(
      (await ReportSchedule.findById(ok.body.schedule._id).lean())!.lastSentAt,
    ).toBeTruthy();
  });
});
