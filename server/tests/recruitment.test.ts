import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/storage.js', () => ({
  uploadPrivateFile: vi.fn(async () => ({
    publicId: 'recruitment-cvs/cv',
    resourceType: 'raw',
    format: 'pdf',
    bytes: 2048,
  })),
  signedDownloadUrl: vi.fn(() => 'https://files.test/cv?sig=1'),
}));

const { default: app } = await import('../app.js');
const { default: Department } = await import('../models/Department.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: Application } = await import('../models/Application.js');
const { default: Requisition } = await import('../models/Requisition.js');
const { default: Checklist } = await import('../models/Checklist.js');
const { default: EmploymentEvent } = await import('../models/EmploymentEvent.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { sentEmails } = await import('../lib/email.js');
const { addMonths } = await import('../lib/time.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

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

const setup = async () => {
  const lead = await createStaff({ role: 'manager' });
  const member = await createStaff();
  const hr = await createStaff({ adminRole: 'hr_admin' });
  const finance = await createStaff({ adminRole: 'finance' });
  const dept = await Department.create({
    name: 'Engineering',
    teamLead: lead._id,
    members: [lead._id, member._id],
  });
  const otherLead = await createStaff({ role: 'manager' });
  const other = await Department.create({
    name: 'Design',
    teamLead: otherLead._id,
    members: [otherLead._id],
  });
  await Staff.updateMany(
    { _id: { $in: [lead._id, member._id] } },
    { department: dept._id },
  );
  return { lead, member, hr, finance, dept, other };
};

const job = (dept: unknown, extra: object = {}) => ({
  title: 'Backend engineer',
  department: String(dept),
  headcount: 1,
  salaryMin: 400000,
  salaryMax: 600000,
  description: 'Build the HR app.',
  ...extra,
});

/** A requisition raised by the lead, approved by finance, posted publicly by HR. */
const openJob = async () => {
  const s = await setup();
  const created = await as(s.lead).post('/api/recruitment/requisitions', {
    ...job(s.dept._id),
    submit: true,
  });
  expect(created.status).toBe(201);
  const rid = created.body.requisition._id;
  expect(
    (
      await as(s.finance).post(`/api/recruitment/requisitions/${rid}/decision`, {
        decision: 'approved',
      })
    ).status,
  ).toBe(200);
  const posted = await as(s.hr).post(`/api/recruitment/requisitions/${rid}/publish`, {
    public: true,
  });
  expect(posted.status).toBe(200);
  return { ...s, rid, slug: posted.body.requisition.slug as string };
};

describe('requisitions [3.6]', () => {
  it('team leads raise requests only for their own department', async () => {
    const { lead, member, dept, other } = await setup();
    expect(
      (await as(lead).post('/api/recruitment/requisitions', job(other._id))).status,
    ).toBe(403);
    expect(
      (await as(member).post('/api/recruitment/requisitions', job(dept._id))).status,
    ).toBe(403);
    const ok = await as(lead).post('/api/recruitment/requisitions', job(dept._id));
    expect(ok.status).toBe(201);
    expect(ok.body.requisition.status).toBe('draft');
    expect(String(ok.body.requisition.hiringManager)).toBe(String(lead._id));
  });

  it('needs approval by someone else before HR can post it', async () => {
    const { hr, finance, dept } = await setup();
    const r = await as(hr).post('/api/recruitment/requisitions', {
      ...job(dept._id),
      submit: true,
    });
    const rid = r.body.requisition._id;
    // Not approved yet: can't post
    expect(
      (
        await as(hr).post(`/api/recruitment/requisitions/${rid}/publish`, {
          public: true,
        })
      ).status,
    ).toBe(400);
    // HR can't approve (no permission)
    expect(
      (
        await as(hr).post(`/api/recruitment/requisitions/${rid}/decision`, {
          decision: 'approved',
        })
      ).status,
    ).toBe(403);
    // Finance rejects, HR edits and resends, then it's approved
    await as(finance).post(`/api/recruitment/requisitions/${rid}/decision`, {
      decision: 'rejected',
      note: 'Budget',
    });
    expect(
      (
        await as(hr).put(`/api/recruitment/requisitions/${rid}`, {
          ...job(dept._id),
          salaryMax: 500000,
        })
      ).status,
    ).toBe(200);
    expect(
      (await as(hr).post(`/api/recruitment/requisitions/${rid}/submit`)).status,
    ).toBe(200);
    expect(
      (
        await as(finance).post(`/api/recruitment/requisitions/${rid}/decision`, {
          decision: 'approved',
        })
      ).status,
    ).toBe(200);
    // After approval the salary range is fixed
    await as(hr).put(`/api/recruitment/requisitions/${rid}`, {
      ...job(dept._id),
      salaryMax: 900000,
      title: 'Senior backend engineer',
    });
    const saved = await Requisition.findById(rid).lean();
    expect(saved!.salaryMax).toBe(500000);
    expect(saved!.title).toBe('Senior backend engineer');
  });

  it('nobody approves their own request', async () => {
    const { dept } = await setup();
    // The seeded super admin raises and tries to approve
    const r = await admin.post('/api/recruitment/requisitions', {
      ...job(dept._id),
      submit: true,
    });
    const res = await admin.post(
      `/api/recruitment/requisitions/${r.body.requisition._id}/decision`,
      { decision: 'approved' },
    );
    expect(res.status).toBe(400);
  });
});

describe('careers page and pipeline [3.6]', () => {
  it('lists only open public jobs and takes applications', async () => {
    const { slug } = await openJob();
    const list = await request(app).get('/api/careers');
    expect(list.status).toBe(200);
    expect(list.body.jobs).toHaveLength(1);
    expect(list.body.jobs[0]._id).toBeUndefined();

    const apply = await request(app)
      .post(`/api/careers/${slug}/apply`)
      .field('name', 'Ngozi Applicant')
      .field('email', 'NGOZI@example.com')
      .field('phone', '0803 123 4567')
      .attach('cv', Buffer.from('%PDF-1.4 cv'), {
        filename: 'cv.pdf',
        contentType: 'application/pdf',
      });
    expect(apply.status).toBe(201);
    const again = await request(app)
      .post(`/api/careers/${slug}/apply`)
      .send({ name: 'Ngozi', email: 'ngozi@example.com' });
    expect(again.status).toBe(400);
    // Honeypot: looks fine, stores nothing
    const bot = await request(app)
      .post(`/api/careers/${slug}/apply`)
      .send({ name: 'Bot', email: 'bot@example.com', website: 'x' });
    expect(bot.status).toBe(201);
    expect(await Application.countDocuments()).toBe(1);
    expect(sentEmails().some((m) => m.to === 'ngozi@example.com')).toBe(true);
  });

  it('interviews: scorecards are hidden until you send yours; staff refer candidates', async () => {
    const { lead, member, hr, rid } = await openJob();
    const referral = await as(member).post(
      `/api/recruitment/requisitions/${rid}/candidates`,
      {
        name: 'Tobi Friend',
        email: 'tobi@example.com',
      },
    );
    expect(referral.status).toBe(201);
    const appId = referral.body.application._id;
    // The referrer can't open the pipeline
    expect((await as(member).get(`/api/recruitment/applications/${appId}`)).status).toBe(
      404,
    );

    const interviewer = await createStaff();
    const sched = await as(lead).post(
      `/api/recruitment/applications/${appId}/interviews`,
      {
        scheduledAt: new Date(Date.now() + 86400000).toISOString(),
        interviewers: [String(lead._id), String(interviewer._id)],
      },
    );
    expect(sched.status).toBe(201);
    expect((await Application.findById(appId).lean())!.stage).toBe('interview');
    const iid = sched.body.interview._id;

    const card = {
      ratings: [{ criterion: 'Skills', rating: 4 }],
      recommendation: 'yes',
      notes: 'Good',
    };
    expect(
      (await as(member).post(`/api/recruitment/interviews/${iid}/scorecard`, card))
        .status,
    ).toBe(403);
    expect(
      (await as(lead).post(`/api/recruitment/interviews/${iid}/scorecard`, card)).status,
    ).toBe(200);
    expect(
      (await as(lead).post(`/api/recruitment/interviews/${iid}/scorecard`, card)).status,
    ).toBe(400);

    // The other interviewer sees the application but not the lead's scorecard yet
    const view = await as(interviewer).get(`/api/recruitment/applications/${appId}`);
    expect(view.status).toBe(200);
    expect(view.body.interviews[0].scorecards).toHaveLength(0);
    expect(view.body.interviews[0].hiddenScorecards).toBe(1);
    expect(view.body.application.notes).toBeUndefined();
    await as(interviewer).post(`/api/recruitment/interviews/${iid}/scorecard`, {
      ...card,
      recommendation: 'strong_yes',
    });
    const after = await as(interviewer).get(`/api/recruitment/applications/${appId}`);
    expect(after.body.interviews[0].scorecards).toHaveLength(2);
    expect(after.body.interviews[0].status).toBe('completed');

    // HR sees everything and can download the CV link (audited)
    expect(
      (await as(hr).get(`/api/recruitment/applications/${appId}`)).body.interviews[0]
        .scorecards,
    ).toHaveLength(2);
    const mine = await as(interviewer).get('/api/recruitment/interviews/mine');
    expect(mine.body.interviews[0].scorecardSent).toBe(true);
  });
});

describe('offers and hiring [3.6]', () => {
  it('sends a PDF offer, hires once, creates the employee, onboarding and an invitation', async () => {
    const { lead, hr, dept, rid, slug } = await openJob();
    await request(app)
      .post(`/api/careers/${slug}/apply`)
      .send({ name: 'Amina Yusuf', email: 'amina@example.com' });
    const appId = String((await Application.findOne().lean())!._id);

    const offerBody = {
      jobTitle: 'Backend engineer',
      department: String(dept._id),
      salary: 500000,
      startDate: '2030-02-03',
      probationMonths: 6,
      manager: String(lead._id),
      expiresAt: '2030-01-20',
    };
    // Only HR makes offers
    expect(
      (await as(lead).post(`/api/recruitment/applications/${appId}/offers`, offerBody))
        .status,
    ).toBe(403);
    const offer = await as(hr).post(
      `/api/recruitment/applications/${appId}/offers`,
      offerBody,
    );
    expect(offer.status).toBe(201);
    const oid = offer.body.offer._id;
    expect(
      (await as(hr).post(`/api/recruitment/applications/${appId}/offers`, offerBody))
        .status,
    ).toBe(400);

    const letter = await as(hr).get(`/api/recruitment/offers/${oid}/letter`).buffer(true);
    expect(letter.headers['content-type']).toContain('application/pdf');
    expect(letter.body.subarray(0, 4).toString()).toBe('%PDF');

    // Can't hire before it's accepted
    expect((await as(hr).post(`/api/recruitment/offers/${oid}/hire`, {})).status).toBe(
      400,
    );
    await as(hr).post(`/api/recruitment/offers/${oid}/send`);
    expect(
      sentEmails().find((m) => m.to === 'amina@example.com' && m.attachments?.length),
    ).toBeTruthy();
    // Sent offers can't be edited
    expect((await as(hr).put(`/api/recruitment/offers/${oid}`, offerBody)).status).toBe(
      400,
    );
    await as(hr).post(`/api/recruitment/offers/${oid}/respond`, { response: 'accepted' });

    const buddy = await createStaff();
    const hired = await as(hr).post(`/api/recruitment/offers/${oid}/hire`, {
      buddy: String(buddy._id),
    });
    expect(hired.status).toBe(201);
    expect((await as(hr).post(`/api/recruitment/offers/${oid}/hire`, {})).status).toBe(
      400,
    );

    const staff = await Staff.findOne({ email: 'amina@example.com' }).lean();
    expect(staff).toMatchObject({
      jobTitle: 'Backend engineer',
      salary: 500000,
      employmentStage: 'probation',
    });
    expect(String(staff!.manager)).toBe(String(lead._id));
    expect(staff!.probationEndDate!.toISOString().slice(0, 10)).toBe(
      addMonths(new Date('2030-02-03'), 6).toISOString().slice(0, 10),
    );
    expect((await Department.findById(dept._id).lean())!.members.map(String)).toContain(
      String(staff!._id),
    );
    expect(
      await EmploymentEvent.countDocuments({ staff: staff!._id, type: 'hired' }),
    ).toBe(1);
    expect((await Requisition.findById(rid).lean())!.status).toBe('filled');
    expect((await Application.findById(appId).lean())!.stage).toBe('hired');

    const invite = sentEmails().find(
      (m) => m.to === 'amina@example.com' && /reset-password\?token=/.test(m.text),
    );
    expect(invite).toBeTruthy();
    // The link works: they set their own password and can sign in
    const token = /token=([a-f0-9]+)/.exec(invite!.text)![1];
    expect(
      (
        await request(app)
          .post('/api/auth/reset-password')
          .send({ token, newPassword: 'Welcome-pass1' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ email: 'amina@example.com', password: 'Welcome-pass1' })
      ).status,
    ).toBe(200);

    const list = await Checklist.findOne({
      staff: staff!._id,
      kind: 'onboarding',
    }).lean();
    expect(list!.items.length).toBeGreaterThan(3);
    expect(String(list!.buddy)).toBe(String(buddy._id));

    const actions = (await AuditLog.find().lean()).map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'recruitment.requisition_approve',
        'recruitment.offer_create',
        'recruitment.offer_send',
        'recruitment.offer_accept',
        'staff.create',
        'recruitment.hire',
        'onboarding.start',
      ]),
    );
  });
});

describe('checklists [3.6]', () => {
  it('each owner ticks their own items; the exit interview stays with HR', async () => {
    const { lead, member, hr, finance } = await setup();
    const res = await as(hr).post('/api/recruitment/checklists', {
      kind: 'offboarding',
      staff: String(member._id),
      date: '2030-03-31',
      reason: 'resignation',
    });
    expect(res.status).toBe(201);
    const cid = res.body.checklist._id;
    expect(
      (
        await as(hr).post('/api/recruitment/checklists', {
          kind: 'offboarding',
          staff: String(member._id),
          date: '2030-03-31',
        })
      ).status,
    ).toBe(400);

    const list = (await as(lead).get(`/api/recruitment/checklists/${cid}`)).body
      .checklist;
    const item = (owner: string) =>
      list.items.find((i: { owner: string }) => i.owner === owner);
    expect(item('manager').canTick).toBe(true);
    expect(item('finance').canTick).toBe(false);
    expect(
      (
        await as(lead).patch(
          `/api/recruitment/checklists/${cid}/items/${item('finance')._id}`,
          { done: true },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await as(finance).patch(
          `/api/recruitment/checklists/${cid}/items/${item('finance')._id}`,
          { done: true },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await as(lead).patch(
          `/api/recruitment/checklists/${cid}/items/${item('manager')._id}`,
          { done: true },
        )
      ).status,
    ).toBe(200);
    // Strangers can't see it
    const stranger = await createStaff();
    expect((await as(stranger).get(`/api/recruitment/checklists/${cid}`)).status).toBe(
      404,
    );

    await as(hr).post(`/api/recruitment/checklists/${cid}/exit-interview`, {
      reasons: ['Career growth'],
      comments: 'Great team',
      wouldReturn: true,
    });
    expect(
      (await as(hr).get(`/api/recruitment/checklists/${cid}`)).body.checklist
        .exitInterview.comments,
    ).toBe('Great team');
    expect(
      (await as(lead).get(`/api/recruitment/checklists/${cid}`)).body.checklist
        .exitInterview,
    ).toBeUndefined();
    expect(
      (await as(member).get(`/api/recruitment/checklists/${cid}`)).body.checklist
        .exitInterview,
    ).toBeUndefined();

    // Ticking everything completes it
    for (const i of (await Checklist.findById(cid).lean())!.items.filter(
      (x) => !x.done,
    )) {
      await as(hr).patch(`/api/recruitment/checklists/${cid}/items/${i._id}`, {
        done: true,
      });
    }
    expect((await Checklist.findById(cid).lean())!.status).toBe('complete');
  });
});
