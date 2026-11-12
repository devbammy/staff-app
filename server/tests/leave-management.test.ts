import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/storage.js', () => ({
  uploadPrivateFile: vi.fn(async () => ({
    publicId: 'leave-attachments/note',
    resourceType: 'image',
    format: 'jpg',
    bytes: 2048,
  })),
  signedDownloadUrl: vi.fn(() => 'https://files.test/note?sig=1'),
}));

const { default: app } = await import('../app.js');
const { default: Department } = await import('../models/Department.js');
const { default: Holiday } = await import('../models/Holiday.js');
const { default: Leave } = await import('../models/Leave.js');
const { default: LeaveLedger } = await import('../models/LeaveLedger.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { default: Staff } = await import('../models/Staff.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

// Lagos = UTC+1
const at = (day: string, hhmm = '12:00') => new Date(`${day}T${hhmm}:00+01:00`);
const setNow = (d: Date) => vi.setSystemTime(d);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow(at('2030-03-04'));
});
afterEach(() => vi.useRealTimers());

const as = (who: { _id: unknown }) => ({
  get: (url: string) => request(app).get(url).set('Cookie', staffCookie(who)),
  post: (url: string, body: object = {}) =>
    request(app).post(url).set('Cookie', staffCookie(who)).send(body),
});
const admin = {
  get: (url: string) => request(app).get(url).set('Cookie', adminCookie()),
  post: (url: string, body: object = {}) =>
    request(app).post(url).set('Cookie', adminCookie()).send(body),
};

/** A team: lead + member in one department, both well past probation. */
const team = async () => {
  const lead = await createStaff({
    role: 'manager',
    startDate: new Date('2025-01-06'),
    gender: 'female',
  });
  const member = await createStaff({ startDate: new Date('2025-01-06'), gender: 'male' });
  const colleague = await createStaff({ startDate: new Date('2025-01-06') });
  const dept = await Department.create({
    name: 'Ops',
    teamLead: lead._id,
    members: [lead._id, member._id, colleague._id],
  });
  await Staff.updateMany(
    { _id: { $in: [lead._id, member._id, colleague._id] } },
    { department: dept._id },
  );
  return { lead, member, colleague, dept };
};

const balanceOf = async (who: { _id: unknown }, type: string) => {
  const res = await as(who).get('/api/leave/balances/me');
  return res.body.balances.find((b: { leaveType: string }) => b.leaveType === type);
};

describe('leave types and eligibility [3.3]', () => {
  it('shows maternity or paternity by gender, and holds annual leave until probation ends', async () => {
    const woman = await createStaff({ gender: 'female' });
    const man = await createStaff({ gender: 'male', employmentStage: 'probation' });
    const codes = async (who: { _id: unknown }) =>
      (await as(who).get('/api/leave/policies')).body.policies.map(
        (p: { code: string }) => p.code,
      );
    expect(await codes(woman)).toContain('maternity leave');
    expect(await codes(woman)).not.toContain('paternity leave');
    expect(await codes(man)).toContain('paternity leave');

    const res = await as(man).post('/api/leave/apply', {
      leaveType: 'annual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-11',
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/after probation/);
  });
});

describe('counting days [3.3]', () => {
  it('counts working days, skipping weekends and holidays; maternity counts calendar days', async () => {
    const { member, lead } = await team();
    await Holiday.create({
      date: new Date('2030-03-13T00:00:00Z'),
      name: 'Company day off',
    });
    // Mon 11 to Sun 17 March: 5 weekdays minus the Wednesday holiday
    const preview = await as(member).get(
      '/api/leave/preview?leaveType=casual%20leave&startDate=2030-03-11&endDate=2030-03-17',
    );
    expect(preview.body).toMatchObject({ ok: true, days: 4 });

    const maternity = await as(lead).get(
      '/api/leave/preview?leaveType=maternity%20leave&startDate=2030-03-11&endDate=2030-03-17',
    );
    expect(maternity.body).toMatchObject({ ok: true, days: 7, needsAttachment: true });

    const weekend = await as(member).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-16',
      endDate: '2030-03-17',
    });
    expect(weekend.status).toBe(400);
    expect(weekend.body.message).toMatch(/rest days or holidays/);
  });
});

describe('balances: accrual, carry-over and expiry [3.3]', () => {
  it('accrues monthly, carries over up to the cap, and lapses unused carry-over', async () => {
    const s = await createStaff({ startDate: new Date('2029-01-01') });
    // 2029: 20 days accrued, none used → 5 carried into 2030, 15 lapse.
    // 2030 by 4 March: Jan–Mar accrual = 5 → 10 in total
    const b = await balanceOf(s, 'annual leave');
    expect(b).toMatchObject({ carriedOver: 5, credited: 5, used: 0, available: 10 });
    expect(b.carryExpiresAt.slice(0, 10)).toBe('2030-04-01');
    // Reading again doesn't add anything
    expect((await balanceOf(s, 'annual leave')).available).toBe(10);
    expect(await LeaveLedger.countDocuments({ staff: s._id, key: 'carry:2030' })).toBe(1);

    // After 1 April the unused carried days lapse; April adds 1.67
    setNow(at('2030-04-02'));
    const after = await balanceOf(s, 'annual leave');
    expect(after).toMatchObject({
      available: 6.67,
      carriedOver: 0,
      carryExpiresAt: null,
    });
    const ledger = await as(s).get(
      '/api/leave/ledger?leaveType=annual%20leave&year=2030',
    );
    expect(ledger.body.entries.map((e: { kind: string }) => e.kind)).toContain('expiry');
  });

  it('doesn’t invent history before balances started being tracked', async () => {
    const { updateSettings } = await import('../services/settingsService.js');
    const leave = (await import('../services/settingsService.js')).DEFAULT_SETTINGS.leave;
    await updateSettings({ leave: { ...leave, balancesStartYear: 2030 } }, null);
    // Joined in 2025, but tracking starts in 2030: no carry-over from before
    const s = await createStaff({ startDate: new Date('2025-01-06') });
    expect(await balanceOf(s, 'annual leave')).toMatchObject({
      carriedOver: 0,
      credited: 5,
    });
    expect(await LeaveLedger.countDocuments({ staff: s._id, year: { $lt: 2030 } })).toBe(
      0,
    );
  });

  it('prorates a yearly entitlement in the joining year and refuses requests beyond the balance', async () => {
    const s = await createStaff({ startDate: new Date('2030-07-01') });
    setNow(at('2030-07-01'));
    // Casual: 5 a year → 2.5 from July
    expect((await balanceOf(s, 'casual leave')).available).toBe(2.5);
    const res = await as(s).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-07-08',
      endDate: '2030-07-10',
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/2\.5 days of casual leave/);
  });

  it('counts pending requests against what’s available', async () => {
    const s = await createStaff({ startDate: new Date('2025-01-06') });
    await as(s)
      .post('/api/leave/apply', {
        leaveType: 'casual leave',
        startDate: '2030-03-11',
        endDate: '2030-03-13',
      })
      .expect(201);
    expect(await balanceOf(s, 'casual leave')).toMatchObject({
      balance: 5,
      pending: 3,
      available: 2,
    });
    const more = await as(s).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-18',
      endDate: '2030-03-20',
    });
    expect(more.status).toBe(400);
  });

  it('HR can adjust a balance, with a reason, and it’s audited', async () => {
    const s = await createStaff({ startDate: new Date('2025-01-06') });
    const denied = await as(s).post(`/api/leave/balances/${s._id}/adjust`, {
      leaveType: 'casual leave',
      days: 2,
      note: 'Bonus days',
    });
    expect(denied.status).toBe(403);
    await admin
      .post(`/api/leave/balances/${s._id}/adjust`, {
        leaveType: 'casual leave',
        days: 2,
        note: 'Worked the Easter weekend',
      })
      .expect(200);
    expect((await balanceOf(s, 'casual leave')).available).toBe(7);
    expect(await AuditLog.countDocuments({ action: 'leave.balance_adjust' })).toBe(1);
  });
});

describe('two-step approval [3.3]', () => {
  it('goes to the team lead, then HR; HR’s approval books the days', async () => {
    const { lead, member, colleague } = await team();
    const req = await as(member).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-12',
    });
    expect(req.status).toBe(201);
    expect(req.body.leave).toMatchObject({ stage: 'manager', days: 2 });
    const id = req.body.leave._id;

    // The person and other staff can't decide
    expect(
      (await as(member).post(`/api/leave/${id}/decision`, { decision: 'approved' }))
        .status,
    ).toBe(403);
    expect(
      (await as(colleague).post(`/api/leave/${id}/decision`, { decision: 'approved' }))
        .status,
    ).toBe(403);

    const queue = await as(lead).get('/api/leave/queue');
    expect(queue.body.leaves).toHaveLength(1);
    const step1 = await as(lead).post(`/api/leave/${id}/decision`, {
      decision: 'approved',
      note: 'Fine by me',
    });
    expect(step1.body.leave).toMatchObject({ status: 'pending', stage: 'hr' });
    expect(step1.body.message).toMatch(/goes to HR/);
    // The lead's part is done
    expect(
      (await as(lead).post(`/api/leave/${id}/decision`, { decision: 'approved' })).status,
    ).toBe(403);

    const step2 = await admin.post(`/api/leave/${id}/decision`, { decision: 'approved' });
    expect(step2.body.leave).toMatchObject({ status: 'approved', stage: null });
    expect(step2.body.leave.approvals.map((a: { level: string }) => a.level)).toEqual([
      'manager',
      'hr',
    ]);
    expect(await balanceOf(member, 'casual leave')).toMatchObject({
      used: 2,
      available: 3,
    });
  });

  it('HR can decide at the team lead step, and a rejection ends it', async () => {
    const { member } = await team();
    const a = await as(member).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-11',
    });
    const approved = await admin.post(`/api/leave/${a.body.leave._id}/decision`, {
      decision: 'approved',
    });
    expect(approved.body.leave.status).toBe('approved');

    const b = await as(member).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-18',
      endDate: '2030-03-18',
    });
    const rejected = await admin.post(`/api/leave/${b.body.leave._id}/decision`, {
      decision: 'rejected',
      note: 'Stock count week',
    });
    expect(rejected.body.leave.status).toBe('rejected');
    expect(await balanceOf(member, 'casual leave')).toMatchObject({
      used: 1,
      pending: 0,
    });
  });

  it('people without a team lead go straight to HR', async () => {
    const s = await createStaff({ startDate: new Date('2025-01-06') });
    const res = await as(s).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-11',
    });
    expect(res.body.leave.stage).toBe('hr');
  });
});

describe('cancelling and ending early [3.3]', () => {
  it('cancelling approved leave that hasn’t started gives the days back', async () => {
    const s = await createStaff({ startDate: new Date('2025-01-06') });
    const r = await as(s).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-13',
    });
    await admin
      .post(`/api/leave/${r.body.leave._id}/decision`, { decision: 'approved' })
      .expect(200);
    expect((await balanceOf(s, 'casual leave')).available).toBe(2);
    await as(s).post(`/api/leave/${r.body.leave._id}/cancel`).expect(200);
    expect((await balanceOf(s, 'casual leave')).available).toBe(5);
    expect((await Leave.findById(r.body.leave._id))?.status).toBe('cancelled');
    // Twice is refused, and nothing changes
    expect((await as(s).post(`/api/leave/${r.body.leave._id}/cancel`)).status).toBe(400);
  });

  it('started leave can’t be cancelled, but the lead can end it early', async () => {
    const { lead, member } = await team();
    const r = await as(member).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-15',
    });
    await admin
      .post(`/api/leave/${r.body.leave._id}/decision`, { decision: 'approved' })
      .expect(200);
    setNow(at('2030-03-12'));
    expect((await as(member).post(`/api/leave/${r.body.leave._id}/cancel`)).status).toBe(
      400,
    );
    const recall = await as(lead).post(`/api/leave/${r.body.leave._id}/recall`, {
      returnDate: '2030-03-14',
    });
    expect(recall.status).toBe(200);
    expect(recall.body.leave.endDate.slice(0, 10)).toBe('2030-03-13');
    expect(recall.body.leave.days).toBe(3);
    // 5 used, 2 back
    expect(await balanceOf(member, 'casual leave')).toMatchObject({
      used: 3,
      available: 2,
    });
  });
});

describe('supporting documents and clashes [3.3]', () => {
  it('sick leave over 2 days needs a note; the lead can open it, others can’t', async () => {
    const { lead, member, colleague } = await team();
    const without = await as(member).post('/api/leave/apply', {
      leaveType: 'sick leave',
      startDate: '2030-03-04',
      endDate: '2030-03-06',
    });
    expect(without.status).toBe(400);
    expect(without.body.message).toMatch(/sick note/);

    const withNote = await request(app)
      .post('/api/leave/apply')
      .set('Cookie', staffCookie(member))
      .field('leaveType', 'sick leave')
      .field('startDate', '2030-03-04')
      .field('endDate', '2030-03-06')
      .attach('attachment', Buffer.from('fake image'), {
        filename: 'note.jpg',
        contentType: 'image/jpeg',
      });
    expect(withNote.status).toBe(201);
    const id = withNote.body.leave._id;
    expect((await as(lead).get(`/api/leave/${id}/attachment`)).body.url).toMatch(
      /files\.test/,
    );
    expect((await as(colleague).get(`/api/leave/${id}/attachment`)).status).toBe(404);
  });

  it('warns about teammates off at the same time, and the calendar hides their leave type', async () => {
    const { member, colleague } = await team();
    const r = await as(colleague).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-12',
      endDate: '2030-03-13',
    });
    await admin
      .post(`/api/leave/${r.body.leave._id}/decision`, { decision: 'approved' })
      .expect(200);
    const preview = await as(member).get(
      '/api/leave/preview?leaveType=casual%20leave&startDate=2030-03-11&endDate=2030-03-12',
    );
    expect(preview.body.clashes).toHaveLength(1);
    expect(preview.body.clashes[0].name).toBe(colleague.name);

    const cal = await as(member).get('/api/leave/calendar?month=2030-03');
    expect(cal.body.leaves).toHaveLength(1);
    expect(cal.body.leaves[0].leaveType).toBeNull();
    const hrCal = await admin.get('/api/leave/calendar?month=2030-03');
    expect(hrCal.body.leaves[0].leaveType).toBe('casual leave');
  });
});

describe('leave types are editable [3.3]', () => {
  it('HR changes an entitlement and adds a new type', async () => {
    const list = await admin.get('/api/leave/policies/all');
    const casual = list.body.policies.find(
      (p: { code: string }) => p.code === 'casual leave',
    );
    await request(app)
      .put(`/api/leave/policies/${casual._id}`)
      .set('Cookie', adminCookie())
      .send({ ...casual, entitlementDays: 8 })
      .expect(200);
    const s = await createStaff({ startDate: new Date('2025-01-06') });
    expect((await balanceOf(s, 'casual leave')).available).toBe(8);

    const study = await admin.post('/api/leave/policies', {
      name: 'Study leave',
      accrual: 'yearly',
      entitlementDays: 10,
      afterProbationOnly: true,
    });
    expect(study.status).toBe(201);
    expect(study.body.policy.code).toBe('study leave');
  });
});
