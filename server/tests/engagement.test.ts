import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/storage.js', () => ({
  uploadPrivateFile: vi.fn(async () => ({
    publicId: 'policies/v2',
    resourceType: 'raw',
    format: 'pdf',
    bytes: 4096,
  })),
  signedDownloadUrl: vi.fn(() => 'https://files.test/policy?sig=1'),
}));

const { default: app } = await import('../app.js');
const { default: Department } = await import('../models/Department.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: InboxItem } = await import('../models/InboxItem.js');
const { default: Announcement } = await import('../models/Announcement.js');
const { default: Ticket } = await import('../models/Ticket.js');
const { default: Feedback } = await import('../models/Feedback.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { default: EmployeeProfile } = await import('../models/EmployeeProfile.js');
const { default: Checklist } = await import('../models/Checklist.js');
const { SurveyParticipation, SurveyResponse } = await import('../models/Survey.js');
const { sentEmails } = await import('../lib/email.js');
const { notify } = await import('../services/notifyService.js');
const { upcomingCelebrations } = await import('../services/engagementService.js');
const { celebrationsTick } = await import('../cronJobs/celebrations.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

afterEach(() => vi.useRealTimers());

const as = (who: { _id: unknown } | 'admin') => {
  const cookie = () => (who === 'admin' ? adminCookie() : staffCookie(who));
  return {
    get: (url: string) => request(app).get(url).set('Cookie', cookie()),
    post: (url: string, body: object = {}) =>
      request(app).post(url).set('Cookie', cookie()).send(body),
    put: (url: string, body: object = {}) =>
      request(app).put(url).set('Cookie', cookie()).send(body),
    patch: (url: string, body: object = {}) =>
      request(app).patch(url).set('Cookie', cookie()).send(body),
  };
};
const admin = as('admin');

/** Two departments; Ops has a lead and three people, Design one. */
const company = async () => {
  const lead = await createStaff({ role: 'manager' });
  const ops = [await createStaff(), await createStaff(), await createStaff()];
  const designer = await createStaff({ role: 'siwes' });
  const designLead = await createStaff({ role: 'manager' });
  const hr = await createStaff({ adminRole: 'hr_admin' });
  const dOps = await Department.create({
    name: 'Ops',
    teamLead: lead._id,
    members: [lead._id, ...ops.map((s) => s._id)],
  });
  const dDesign = await Department.create({
    name: 'Design',
    teamLead: designLead._id,
    members: [designLead._id, designer._id],
  });
  await Staff.updateMany(
    { _id: { $in: [lead._id, ...ops.map((s) => s._id)] } },
    { department: dOps._id },
  );
  await Staff.updateMany(
    { _id: { $in: [designLead._id, designer._id] } },
    { department: dDesign._id },
  );
  return { lead, ops, designer, designLead, hr, dOps, dDesign };
};

describe('notification centre [3.7]', () => {
  it('follows preferences: email can be off, but approvals always reach the app', async () => {
    const a = await createStaff();
    await as(a).put('/api/notifications/preferences', {
      channels: { leave: { email: false }, approvals: { inApp: false, email: false } },
    });
    const prefs = (await as(a).get('/api/notifications/preferences')).body;
    expect(prefs.channels.approvals.inApp).toBe(true);

    const before = sentEmails().length;
    await notify([String(a._id)], { category: 'leave', title: 'Leave approved' });
    await notify([String(a._id)], { category: 'approvals', title: 'Approve this' });
    expect(sentEmails().length).toBe(before); // both emails off
    const inbox = await as(a).get('/api/notifications/inbox');
    expect(inbox.body.unread).toBe(2);

    await as(a).post('/api/notifications/inbox/read', { all: true });
    expect((await as(a).get('/api/notifications/inbox/unread-count')).body.unread).toBe(
      0,
    );
  });

  it('a leave request lands in the line manager’s bell', async () => {
    const { lead, ops } = await company();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-03-04T09:00:00+01:00'));
    const res = await as(ops[0]).post('/api/leave/apply', {
      leaveType: 'casual leave',
      startDate: '2030-03-11',
      endDate: '2030-03-12',
      reason: 'Family',
    });
    expect(res.status).toBe(201);
    const items = await InboxItem.find({ staff: lead._id }).lean();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      category: 'approvals',
      link: '/staff/team-approvals',
    });
  });
});

describe('announcements [3.7]', () => {
  it('targets departments or roles, tracks reads and confirmations, and reminds', async () => {
    const { lead, ops, designer, dOps } = await company();
    const byDept = await admin.post('/api/announcements', {
      title: 'Ops offsite',
      body: 'Friday',
      audience: 'departments',
      departments: [String(dOps._id)],
      requiresAck: true,
    });
    expect(byDept.status).toBe(201);
    expect(byDept.body.announcement.recipients).toHaveLength(4); // lead + 3
    const aid = byDept.body.announcement._id;
    // The designer isn't in it
    expect((await as(designer).get(`/api/announcements/${aid}`)).status).toBe(404);
    expect(
      (await as(designer).get('/api/announcements/mine')).body.announcements,
    ).toHaveLength(0);

    // Opening it counts as read; confirming is separate and audited
    await as(ops[0]).get(`/api/announcements/${aid}`);
    await as(ops[0]).get(`/api/announcements/${aid}`);
    await as(ops[0]).post(`/api/announcements/${aid}/acknowledge`);
    const saved = await Announcement.findById(aid).lean();
    expect(saved!.reads).toHaveLength(1);
    expect(saved!.acks).toHaveLength(1);
    expect(await AuditLog.countDocuments({ action: 'announcement.acknowledge' })).toBe(1);

    const stats = (await admin.get(`/api/announcements/${aid}`)).body.stats;
    expect(stats).toMatchObject({ total: 4, read: 1, acknowledged: 1 });

    const remind = await admin.post(`/api/announcements/${aid}/remind`);
    expect(remind.body.people).toBe(3);
    expect(await InboxItem.countDocuments({ staff: lead._id, title: /^Reminder/ })).toBe(
      1,
    );

    const byRole = await admin.post('/api/announcements', {
      title: 'SIWES',
      body: 'x',
      audience: 'roles',
      roles: ['siwes'],
    });
    expect(byRole.body.announcement.recipients.map(String)).toEqual([
      String(designer._id),
    ]);
  });

  it('team leads post only to their own department; staff can’t post', async () => {
    const { lead, ops, dDesign } = await company();
    const own = await as(lead).post('/api/announcements', {
      title: 'Standup moved',
      body: '10:00',
      audience: 'all',
    });
    expect(own.status).toBe(201);
    // "all" from a lead is narrowed to their team
    expect(own.body.announcement.audience).toBe('departments');
    expect(own.body.announcement.recipients).toHaveLength(4);
    expect(
      (
        await as(lead).post('/api/announcements', {
          title: 'x',
          body: 'y',
          audience: 'departments',
          departments: [String(dDesign._id)],
        })
      ).status,
    ).toBe(403);
    expect(
      (await as(ops[0]).post('/api/announcements', { title: 'x', body: 'y' })).status,
    ).toBe(403);
    // The lead sees their own in the manage list; someone else's stats are hidden
    expect(
      (await as(lead).get('/api/announcements/manage')).body.announcements,
    ).toHaveLength(1);
  });
});

describe('policies [3.7]', () => {
  it('seeds the two PDFs; acknowledgement is per version; a new version asks again', async () => {
    const { ops } = await company();
    const mine = await as(ops[0]).get('/api/policies');
    expect(mine.body.policies.map((p: { url: string }) => p.url)).toEqual(
      expect.arrayContaining([
        '/Rules_and_Regulation_2026.pdf',
        '/StarTechOne_Full_HR_Policy_Explanatory_Guide.pdf',
      ]),
    );
    const pid = mine.body.policies[0]._id;
    expect((await as(ops[0]).post(`/api/policies/${pid}/acknowledge`)).status).toBe(200);
    expect((await as(ops[0]).post(`/api/policies/${pid}/acknowledge`)).status).toBe(200); // idempotent
    let report = (await admin.get('/api/policies/report')).body.policies.find(
      (p: { _id: string }) => p._id === pid,
    );
    expect(report.acknowledged).toBe(1);

    // Staff can't publish
    expect((await as(ops[0]).post(`/api/policies/${pid}/versions`)).status).toBe(403);
    const v2 = await request(app)
      .post(`/api/policies/${pid}/versions`)
      .set('Cookie', adminCookie())
      .field('title', 'Rules and regulations 2026')
      .field('requiresAck', 'true')
      .field('versionNote', 'New dress code section')
      .attach('file', Buffer.from('%PDF-1.4'), {
        filename: 'rules-v2.pdf',
        contentType: 'application/pdf',
      });
    expect(v2.status).toBe(200);
    expect(v2.body.policy.version).toBe(2);
    const after = (await as(ops[0]).get('/api/policies')).body.policies.find(
      (p: { _id: string }) => p._id === pid,
    );
    expect(after.acknowledgedAt).toBeNull();
    expect(after.previouslyAcknowledged).toBe(true);
    report = (await admin.get('/api/policies/report')).body.policies.find(
      (p: { _id: string }) => p._id === pid,
    );
    expect(report.acknowledged).toBe(0);
    expect((await as(ops[0]).get(`/api/policies/${pid}/file`)).body.url).toContain(
      'files.test',
    );
  });

  it('accepting every policy ticks the new starter’s handbook item', async () => {
    const { ops } = await company();
    const list = await Checklist.create({
      kind: 'onboarding',
      staff: ops[0]._id,
      date: new Date(),
      items: [
        { title: 'Read and accept the staff handbook and policies', owner: 'employee' },
        { title: 'Laptop', owner: 'it' },
      ],
    });
    const policies = (await as(ops[0]).get('/api/policies')).body.policies;
    await as(ops[0]).post(`/api/policies/${policies[0]._id}/acknowledge`);
    expect((await Checklist.findById(list._id).lean())!.items[0].done).toBe(false);
    await as(ops[0]).post(`/api/policies/${policies[1]._id}/acknowledge`);
    expect((await Checklist.findById(list._id).lean())!.items[0].done).toBe(true);
  });
});

describe('help desk [3.7]', () => {
  it('sets deadlines by priority, hides internal notes, and reopens on a reply', async () => {
    const { ops, hr } = await company();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-03-04T09:00:00+01:00'));
    // Staff can't set "urgent": it becomes "high" (4h / 24h by default)
    const created = await as(ops[0]).post('/api/tickets', {
      title: 'Laptop won’t boot',
      category: 'it',
      priority: 'urgent',
      message: 'Black screen',
    });
    expect(created.status).toBe(201);
    const t = created.body.ticket;
    expect(t.priority).toBe('high');
    expect(new Date(t.responseDueAt).toISOString()).toBe('2030-03-04T12:00:00.000Z');
    expect(new Date(t.resolveDueAt).toISOString()).toBe('2030-03-05T08:00:00.000Z');
    // HR (an agent) was told
    expect(await InboxItem.countDocuments({ staff: hr._id, category: 'helpdesk' })).toBe(
      1,
    );

    // Agent: internal note, then a public reply (first response, assigned to them)
    await as(hr).post(`/api/tickets/${t._id}/messages`, {
      message: 'Probably the RAM',
      internal: true,
    });
    await as(hr).post(`/api/tickets/${t._id}/messages`, {
      message: 'Bring it to IT at 2pm',
    });
    const mine = (await as(ops[0]).get(`/api/tickets/${t._id}`)).body.ticket;
    expect(mine.messages.map((m: { message: string }) => m.message)).toEqual([
      'Black screen',
      'Bring it to IT at 2pm',
    ]);
    const agentView = (await as(hr).get(`/api/tickets/${t._id}`)).body.ticket;
    expect(agentView.messages).toHaveLength(3);
    expect(agentView.status).toBe('in_progress');
    expect(String(agentView.assignee._id)).toBe(String(hr._id));

    // Resolved, then the requester says it's not fixed: back to open
    await as(hr).patch(`/api/tickets/${t._id}`, { status: 'resolved' });
    await as(ops[0]).post(`/api/tickets/${t._id}/messages`, { message: 'Still black' });
    expect((await Ticket.findById(t._id).lean())!.status).toBe('open');

    // Raising the priority moves deadlines (from when it was raised); overdue shows in the queue
    await as(hr).patch(`/api/tickets/${t._id}`, { priority: 'urgent' });
    vi.setSystemTime(new Date('2030-03-04T20:00:00+01:00'));
    const queue = await as(hr).get('/api/tickets?overdue=1');
    expect(queue.body.tickets).toHaveLength(1);
    expect(queue.body.tickets[0].resolveBreached).toBe(true);
    expect(queue.body.summary.overdue).toBe(1);
    // Staff can't see the queue or other people's tickets
    expect((await as(ops[1]).get('/api/tickets')).status).toBe(403);
    expect((await as(ops[1]).get(`/api/tickets/${t._id}`)).status).toBe(404);
  });

  it('only assigns to help desk agents', async () => {
    const { ops } = await company();
    const t = (await as(ops[0]).post('/api/tickets', { title: 'x', message: 'y' })).body
      .ticket;
    expect(
      (await admin.patch(`/api/tickets/${t._id}`, { assignee: String(ops[1]._id) }))
        .status,
    ).toBe(400);
  });
});

describe('pulse surveys [3.7]', () => {
  const survey = {
    title: 'Pulse',
    anonymous: true,
    questions: [
      { kind: 'scale', text: 'I have what I need' },
      { kind: 'enps', text: 'Recommend us?' },
      { kind: 'text', text: 'Anything else?' },
    ],
  };

  it('keeps answers anonymous, once per person, and hides results until enough people answer', async () => {
    const { lead, ops, designer, designLead } = await company();
    const created = await admin.post('/api/engagement/surveys', survey);
    expect(created.status).toBe(201);
    const sid = created.body.survey._id;
    // Staff can't see admin results or run surveys
    expect((await as(ops[0]).get(`/api/engagement/surveys/${sid}/results`)).status).toBe(
      403,
    );
    await admin.post(`/api/engagement/surveys/${sid}/open`);

    const answer = (who: { _id: unknown }, q1: number, q2: number, text?: string) =>
      as(who).post(`/api/engagement/surveys/${sid}/respond`, {
        answers: [
          { key: 'q1', value: q1 },
          { key: 'q2', value: q2 },
          ...(text ? [{ key: 'q3', value: text }] : []),
        ],
      });
    expect((await answer(ops[0], 4, 9, 'More tea')).status).toBe(200);
    expect((await answer(ops[0], 4, 9)).status).toBe(400); // once only
    expect((await answer(ops[1], 6, 9)).status).toBe(400); // 1..5
    await answer(ops[1], 3, 6);

    // Two answers: hidden
    let r = (await admin.get(`/api/engagement/surveys/${sid}/results`)).body;
    expect(r).toMatchObject({ hidden: true, responses: 2 });

    await answer(ops[2], 5, 10);
    await answer(lead, 2, 4);
    await answer(designer, 4, 8);
    r = (await admin.get(`/api/engagement/surveys/${sid}/results`)).body;
    expect(r.hidden).toBe(false);
    expect(r.questions[0].average).toBe(3.6);
    // eNPS from 9, 6, 10, 4, 8: promoters (9–10) 2, detractors (0–6) 2 → 0
    expect(r.questions[1].enps).toBe(0);
    expect(r.questions[2].comments).toEqual(['More tea']);
    // Ops has 4 answers (shown), Design 1 (hidden)
    const byName = Object.fromEntries(
      r.departments.map((d: { name: string }) => [d.name, d]),
    );
    expect(byName.Ops.hidden).toBe(false);
    expect(byName.Design.hidden).toBe(true);
    expect(byName.Design.averages).toEqual([]);

    // Nothing links an answer to a person
    const stored = await SurveyResponse.find({ survey: sid }).lean();
    expect(stored.every((x) => x.staff === null && !('createdAt' in x))).toBe(true);
    expect(await SurveyParticipation.countDocuments({ survey: sid })).toBe(5);
    expect(
      (await as(designLead).get('/api/engagement/surveys/mine')).body.surveys[0].answered,
    ).toBe(false);
  });
});

describe('anonymous feedback [3.7]', () => {
  it('stores no person; the sender follows up with their private code', async () => {
    const { ops, hr } = await company();
    const sent = await as(ops[0]).post('/api/engagement/feedback', {
      topic: 'concern',
      message: 'Late meetings',
    });
    expect(sent.status).toBe(201);
    const code = sent.body.code as string;
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    const stored = await Feedback.findOne().select('+codeHash').lean();
    expect(JSON.stringify(stored)).not.toContain(String(ops[0]._id));
    expect(stored!.codeHash).not.toBe(code);
    // HR was told (no name)
    expect(
      await InboxItem.countDocuments({ staff: hr._id, title: 'New anonymous feedback' }),
    ).toBe(1);

    const list = await as(hr).get('/api/engagement/feedback');
    const fid = list.body.feedback[0]._id;
    await as(hr).post(`/api/engagement/feedback/${fid}/reply`, {
      message: 'Thanks, we’ll look at meeting times',
    });
    const seen = await as(ops[0]).post('/api/engagement/feedback/lookup', {
      code: code.toLowerCase(),
    });
    expect(seen.body.feedback.replies[0]).toMatchObject({
      from: 'hr',
      message: 'Thanks, we’ll look at meeting times',
    });
    await as(ops[0]).post('/api/engagement/feedback/reply', {
      code,
      message: 'Thank you',
    });
    expect((await Feedback.findById(fid).lean())!.status).toBe('new');
    expect(
      (await as(ops[1]).post('/api/engagement/feedback/lookup', { code: 'ZZZZZZZZ' }))
        .status,
    ).toBe(404);
    // Staff can't read the inbox of feedback
    expect((await as(ops[0]).get('/api/engagement/feedback')).status).toBe(403);
  });
});

describe('birthdays and anniversaries [3.7]', () => {
  it('lists upcoming ones, respects "hide my birthday", and the daily note runs once', async () => {
    const { ops, lead } = await company();
    const now = new Date('2030-06-10T09:00:00+01:00');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    await EmployeeProfile.create({
      staff: ops[0]._id,
      dateOfBirth: new Date('1995-06-10'),
    });
    await EmployeeProfile.create({
      staff: ops[1]._id,
      dateOfBirth: new Date('1990-06-15'),
    });
    await Staff.updateOne({ _id: ops[2]._id }, { startDate: new Date('2027-06-12') });
    await as(ops[1]).put('/api/notifications/preferences', { showBirthday: false });

    const list = await upcomingCelebrations(7, now);
    expect(list.map((c) => [c.staff._id, c.kind, c.today])).toEqual([
      [String(ops[0]._id), 'birthday', true],
      [String(ops[2]._id), 'anniversary', false],
    ]);
    expect(list[1].years).toBe(3);
    // No year of birth leaves the server
    const api = await as(ops[1]).get('/api/engagement/celebrations?days=7');
    expect(JSON.stringify(api.body)).not.toContain('1995');

    const first = await celebrationsTick(now);
    expect(first).toMatchObject({ ran: true, result: 1 });
    expect(await celebrationsTick(now)).toMatchObject({ ran: false });
    expect(
      await InboxItem.countDocuments({ staff: ops[0]._id, title: /Happy birthday/ }),
    ).toBe(1);
    expect(
      await InboxItem.countDocuments({ staff: lead._id, category: 'celebrations' }),
    ).toBe(1);
  });
});
