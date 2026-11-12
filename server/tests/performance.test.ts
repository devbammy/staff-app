import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/email.js', async (orig) => ({
  ...(await orig<typeof import('../lib/email.js')>()),
  sendEmail: vi.fn(async () => true),
}));

const { default: app } = await import('../app.js');
const { default: Department } = await import('../models/Department.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: Task } = await import('../models/Task.js');
const { default: Attendance } = await import('../models/Attendance.js');
const { default: Appraisal } = await import('../models/Appraisal.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');
const { goalProgress, keyFor } = await import('../services/performanceService.js');

const as = (who: { _id: unknown } | 'admin') => {
  // Signed per request so it's valid under fake timers
  const cookie = () => (who === 'admin' ? adminCookie() : staffCookie(who));
  return {
    get: (url: string) => request(app).get(url).set('Cookie', cookie()),
    post: (url: string, body: object = {}) =>
      request(app).post(url).set('Cookie', cookie()).send(body),
    put: (url: string, body: object = {}) =>
      request(app).put(url).set('Cookie', cookie()).send(body),
  };
};
const admin = as('admin');
afterEach(() => vi.useRealTimers());

const team = async () => {
  const lead = await createStaff({ role: 'manager' });
  const member = await createStaff();
  const colleague = await createStaff();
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

const templateId = async () => {
  const res = await admin.get('/api/performance/templates');
  expect(res.status).toBe(200);
  return res.body.templates[0]._id as string;
};

const newCycle = async (overrides: object = {}) => {
  const res = await admin.post('/api/performance/cycles', {
    name: 'Q1 2030',
    kind: 'quarterly',
    periodStart: '2030-01-01',
    periodEnd: '2030-03-31',
    selfDue: '2030-04-07',
    template: await templateId(),
    ...overrides,
  });
  expect(res.status).toBe(201);
  return res.body.cycle._id as string;
};

const allRatings = (keys: string[], rating = 4) => keys.map((key) => ({ key, rating }));
const KEYS = [
  'quality',
  'delivery',
  'collaboration',
  'communication',
  'ownership',
  'reliability',
];

describe('performance helpers [3.5]', () => {
  it('computes goal progress from key results, capped at 100%', () => {
    expect(goalProgress([], 40)).toBe(40);
    expect(
      goalProgress(
        [
          { target: 10, current: 5 },
          { target: 4, current: 8 },
        ],
        0,
      ),
    ).toBe(75);
  });
  it('makes competency keys', () => {
    expect(keyFor('Quality of work!')).toBe('quality_of_work');
  });
});

describe('review cycles [3.5]', () => {
  it('only HR manages templates and cycles', async () => {
    const { member } = await team();
    expect((await as(member).get('/api/performance/cycles')).status).toBe(403);
    expect((await as(member).get('/api/performance/templates')).status).toBe(403);
  });

  it('runs a full cycle: self → manager → calibration → closed → acknowledged', async () => {
    const { lead, member, colleague, dept } = await team();
    // Evidence in the period: task A finished on 9 Feb, before it was due
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-02-09T12:00:00+01:00'));
    await Task.create([
      {
        title: 'A',
        assignedTo: member._id,
        assignedBy: 'Manager',
        department: dept._id,
        status: 'completed',
        dueDate: new Date('2030-02-10'),
      },
      {
        title: 'B',
        assignedTo: member._id,
        assignedBy: 'Manager',
        department: dept._id,
        status: 'pending',
        dueDate: new Date('2030-02-20'),
      },
    ]);
    await Attendance.create([
      { staff: member._id, date: new Date('2030-02-03'), status: 'present' },
      { staff: member._id, date: new Date('2030-02-04'), status: 'late' },
      { staff: member._id, date: new Date('2030-02-05'), status: 'absent' },
    ]);
    // Review time: task B is now overdue
    vi.setSystemTime(new Date('2030-04-02T12:00:00+01:00'));

    const cycleId = await newCycle();
    const launch = await admin.post(`/api/performance/cycles/${cycleId}/launch`);
    expect(launch.status).toBe(200);
    expect(launch.body.people).toBe(3); // lead, member, colleague; not the seeded admin
    // Launching twice is refused
    expect((await admin.post(`/api/performance/cycles/${cycleId}/launch`)).status).toBe(
      400,
    );

    const mine = await as(member).get('/api/performance/mine');
    const appraisalId = mine.body.reviews[0]._id;
    expect(mine.body.reviews[0].stage).toBe('self');
    expect(String(mine.body.reviews[0].manager._id)).toBe(String(lead._id));

    // Self-review: must rate everything to submit
    const partial = await as(member).put(
      `/api/performance/appraisals/${appraisalId}/self`,
      {
        ratings: allRatings(KEYS.slice(0, 2)),
        submit: true,
      },
    );
    expect(partial.status).toBe(400);
    const self = await as(member).put(`/api/performance/appraisals/${appraisalId}/self`, {
      ratings: allRatings(KEYS, 5),
      summary: 'Good quarter',
      submit: true,
    });
    expect(self.status).toBe(200);

    // A colleague can't read it; the manager can, with live evidence
    expect(
      (await as(colleague).get(`/api/performance/appraisals/${appraisalId}`)).status,
    ).toBe(404);
    const view = await as(lead).get(`/api/performance/appraisals/${appraisalId}`);
    expect(view.status).toBe(200);
    expect(view.body.role).toBe('manager');
    expect(view.body.inputs.tasks).toMatchObject({
      total: 2,
      completed: 1,
      onTimeRate: 100,
      overdue: 1,
    });
    expect(view.body.inputs.attendance).toMatchObject({
      present: 1,
      late: 1,
      absent: 1,
      punctualityRate: 50,
    });

    // Manager review needs an overall rating
    expect(
      (
        await as(lead).put(`/api/performance/appraisals/${appraisalId}/manager`, {
          ratings: allRatings(KEYS),
          submit: true,
        })
      ).status,
    ).toBe(400);
    const mgr = await as(lead).put(`/api/performance/appraisals/${appraisalId}/manager`, {
      ratings: allRatings(KEYS, 4),
      summary: 'Solid',
      overall: 4,
      submit: true,
    });
    expect(mgr.status).toBe(200);
    expect(mgr.body.appraisal.stage).toBe('calibration');
    expect(mgr.body.appraisal.inputs.tasks.total).toBe(2);

    // Before it's done, the person doesn't see the manager's review
    const early = await as(member).get(`/api/performance/appraisals/${appraisalId}`);
    expect(early.body.appraisal.managerReview).toBeUndefined();

    // Can't close while others are still waiting
    await admin.post(`/api/performance/cycles/${cycleId}/advance`, { to: 'calibration' });
    expect(
      (await admin.post(`/api/performance/cycles/${cycleId}/advance`, { to: 'closed' }))
        .status,
    ).toBe(400);

    // HR calibrates down; team leads can't
    expect(
      (
        await as(lead).post(`/api/performance/appraisals/${appraisalId}/calibrate`, {
          finalRating: 5,
        })
      ).status,
    ).toBe(403);
    const cal = await admin.post(`/api/performance/appraisals/${appraisalId}/calibrate`, {
      finalRating: 3,
      note: 'In line with the team',
    });
    expect(cal.status).toBe(200);
    const grid = await admin.get(`/api/performance/cycles/${cycleId}`);
    expect(
      grid.body.distribution.find((d: { rating: number }) => d.rating === 4).proposed,
    ).toBe(1);
    expect(
      grid.body.distribution.find((d: { rating: number }) => d.rating === 3).final,
    ).toBe(1);

    // Finish the others so the cycle can close
    for (const a of await Appraisal.find({ cycle: cycleId, _id: { $ne: appraisalId } })) {
      a.set({
        stage: 'calibration',
        managerReview: { overall: 3, ratings: allRatings(KEYS, 3) },
      });
      await a.save();
    }
    const close = await admin.post(`/api/performance/cycles/${cycleId}/advance`, {
      to: 'closed',
    });
    expect(close.status).toBe(200);
    const others = await Appraisal.find({
      cycle: cycleId,
      _id: { $ne: appraisalId },
    }).lean();
    expect(
      others.every((o) => o.stage === 'done' && o.calibration?.finalRating === 3),
    ).toBe(true);

    // Now the person sees the result, and acknowledges once
    const done = await as(member).get(`/api/performance/appraisals/${appraisalId}`);
    expect(done.body.appraisal.calibration.finalRating).toBe(3);
    expect(done.body.appraisal.calibration.note).toBeUndefined();
    expect(done.body.appraisal.managerReview.overall).toBe(4);
    const ack = await as(member).post(
      `/api/performance/appraisals/${appraisalId}/acknowledge`,
      { comment: 'Thanks' },
    );
    expect(ack.status).toBe(200);
    expect(
      (await as(member).post(`/api/performance/appraisals/${appraisalId}/acknowledge`))
        .status,
    ).toBe(400);

    const actions = (await AuditLog.find().lean()).map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'performance.cycle_launch',
        'performance.self_submit',
        'performance.manager_submit',
        'performance.calibrate',
        'performance.cycle_close',
        'performance.acknowledge',
      ]),
    );
  });

  it('limits a cycle to chosen departments', async () => {
    const { dept } = await team();
    await createStaff(); // not in Ops
    const cycleId = await newCycle({ departments: [String(dept._id)] });
    const res = await admin.post(`/api/performance/cycles/${cycleId}/launch`);
    expect(res.body.people).toBe(3);
  });

  it('collects anonymous 360 feedback when the template allows it', async () => {
    const { lead, member, colleague } = await team();
    const t = await admin.post('/api/performance/templates', {
      name: '360',
      competencies: [{ name: 'Teamwork' }],
      selfReview: false,
      includeGoals: false,
      peerFeedback: true,
    });
    expect(t.status).toBe(201);
    const cycleId = await newCycle({ template: t.body.template._id });
    await admin.post(`/api/performance/cycles/${cycleId}/launch`);
    const a = await Appraisal.findOne({ cycle: cycleId, staff: member._id });
    expect(a!.stage).toBe('manager'); // no self-review in this template

    // Only the manager or HR can ask; the person can't ask about themselves
    expect(
      (
        await as(colleague).post(`/api/performance/appraisals/${a!._id}/peers`, {
          reviewers: [String(lead._id)],
        })
      ).status,
    ).toBe(403);
    const ask = await as(lead).post(`/api/performance/appraisals/${a!._id}/peers`, {
      reviewers: [String(colleague._id), String(member._id)],
    });
    expect(ask.status).toBe(200);
    expect(ask.body.appraisal.peers).toHaveLength(1);

    const requests = await as(colleague).get('/api/performance/mine');
    expect(requests.body.feedbackRequests).toHaveLength(1);
    const peerView = await as(colleague).get(`/api/performance/appraisals/${a!._id}`);
    expect(peerView.body.role).toBe('peer');
    expect(peerView.body.appraisal.managerReview).toBeUndefined();

    const send = await as(colleague).post(
      `/api/performance/appraisals/${a!._id}/peer-feedback`,
      {
        strengths: 'Helpful',
        improvements: 'Speak up more',
      },
    );
    expect(send.status).toBe(200);
    expect(
      (
        await as(colleague).post(`/api/performance/appraisals/${a!._id}/peer-feedback`, {
          strengths: 'x',
          improvements: 'y',
        })
      ).status,
    ).toBe(400);

    // Finish and close: the person sees the words, not the name
    await as(lead).put(`/api/performance/appraisals/${a!._id}/manager`, {
      ratings: [{ key: 'teamwork', rating: 4 }],
      overall: 4,
      submit: true,
    });
    await Appraisal.updateMany(
      { cycle: cycleId, stage: 'manager' },
      { stage: 'calibration', managerReview: { overall: 3 } },
    );
    expect(
      (await admin.post(`/api/performance/cycles/${cycleId}/advance`, { to: 'closed' }))
        .status,
    ).toBe(200);
    const result = await as(member).get(`/api/performance/appraisals/${a!._id}`);
    expect(result.body.appraisal.peers).toEqual([
      { strengths: 'Helpful', improvements: 'Speak up more' },
    ]);
  });

  it('refuses peer requests when the template has no 360', async () => {
    const { lead, member, colleague } = await team();
    const cycleId = await newCycle();
    await admin.post(`/api/performance/cycles/${cycleId}/launch`);
    const a = await Appraisal.findOne({ cycle: cycleId, staff: member._id });
    const res = await as(lead).post(`/api/performance/appraisals/${a!._id}/peers`, {
      reviewers: [String(colleague._id)],
    });
    expect(res.status).toBe(400);
  });
});

describe('goals [3.5]', () => {
  it('lets the person and their manager manage goals, not colleagues', async () => {
    const { lead, member, colleague } = await team();
    const own = await as(member).post('/api/performance/goals', {
      title: 'Ship the app',
      keyResults: [
        { title: 'Screens', target: 10, current: 5 },
        { title: 'Tests', target: 20, current: 20 },
      ],
      dueDate: '2030-03-31',
    });
    expect(own.status).toBe(201);
    expect(own.body.goal.progress).toBe(75);

    const byLead = await as(lead).post('/api/performance/goals', {
      staff: String(member._id),
      title: 'Mentor intern',
    });
    expect(byLead.status).toBe(201);
    expect(
      (
        await as(colleague).post('/api/performance/goals', {
          staff: String(member._id),
          title: 'Nope',
        })
      ).status,
    ).toBe(403);
    expect(
      (await as(colleague).get(`/api/performance/goals?staff=${member._id}`)).status,
    ).toBe(403);

    const upd = await as(member).put(`/api/performance/goals/${own.body.goal._id}`, {
      keyResults: [
        { title: 'Screens', target: 10, current: 10 },
        { title: 'Tests', target: 20, current: 20 },
      ],
    });
    expect(upd.body.goal.progress).toBe(100);
    const done = await as(lead).put(`/api/performance/goals/${byLead.body.goal._id}`, {
      status: 'done',
    });
    expect(done.body.goal.progress).toBe(100);
  });
});

describe('PIPs [3.5]', () => {
  it('manager opens, checks in and closes a plan; person can read it', async () => {
    const { lead, member, colleague } = await team();
    const body = {
      staff: String(member._id),
      reason: 'Missed deadlines',
      startDate: '2030-04-01',
      endDate: '2030-06-30',
      objectives: [{ title: 'Deliver on time', measure: '90% on time' }],
    };
    expect((await as(colleague).post('/api/performance/pips', body)).status).toBe(403);
    const created = await as(lead).post('/api/performance/pips', body);
    expect(created.status).toBe(201);
    expect((await as(lead).post('/api/performance/pips', body)).status).toBe(400); // already active
    const pipId = created.body.pip._id;

    expect((await as(member).get(`/api/performance/pips/${pipId}`)).body.canManage).toBe(
      false,
    );
    expect((await as(colleague).get(`/api/performance/pips/${pipId}`)).status).toBe(404);
    expect(
      (await as(member).post(`/api/performance/pips/${pipId}/check-in`, { note: 'x' }))
        .status,
    ).toBe(403);

    const objId = created.body.pip.objectives[0]._id;
    const ci = await as(lead).post(`/api/performance/pips/${pipId}/check-in`, {
      note: 'Better this month',
      objectives: [{ id: objId, status: 'met' }],
    });
    expect(ci.status).toBe(200);
    expect(ci.body.pip.objectives[0].status).toBe('met');

    // Extending needs a later date
    expect(
      (
        await as(lead).post(`/api/performance/pips/${pipId}/close`, {
          outcome: 'extended',
          note: 'More time',
        })
      ).status,
    ).toBe(400);
    const ext = await as(lead).post(`/api/performance/pips/${pipId}/close`, {
      outcome: 'extended',
      note: 'More time',
      endDate: '2030-07-31',
    });
    expect(ext.body.pip.status).toBe('extended');
    const passed = await admin.post(`/api/performance/pips/${pipId}/close`, {
      outcome: 'passed',
      note: 'Met all',
    });
    expect(passed.body.pip.status).toBe('passed');
    expect(
      (await as(lead).post(`/api/performance/pips/${pipId}/check-in`, { note: 'late' }))
        .status,
    ).toBe(400);

    const mine = await as(member).get('/api/performance/mine');
    expect(mine.body.pips).toHaveLength(1);
    const actions = (await AuditLog.find({ 'entity.type': 'Pip' }).lean()).map(
      (l) => l.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'performance.pip_create',
        'performance.pip_check_in',
        'performance.pip_close',
      ]),
    );
  });
});
