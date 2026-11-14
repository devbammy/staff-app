import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';

const deleted: string[] = [];
vi.mock('../lib/storage.js', () => ({
  uploadPrivateFile: vi.fn(),
  signedDownloadUrl: vi.fn(() => 'https://files.test/x'),
  deletePrivateFile: vi.fn(async (f: { publicId: string }) => {
    deleted.push(f.publicId);
    return true;
  }),
}));

const { default: app } = await import('../app.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: EmployeeProfile } = await import('../models/EmployeeProfile.js');
const { default: EmployeeDocument } = await import('../models/EmployeeDocument.js');
const { default: Attendance } = await import('../models/Attendance.js');
const { default: Ticket } = await import('../models/Ticket.js');
const { default: Candidate } = await import('../models/Candidate.js');
const { default: Application } = await import('../models/Application.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { default: DataRequest } = await import('../models/DataRequest.js');
const { encryptValue } = await import('../lib/crypto.js');
const { retentionTick } = await import('../cronJobs/retention.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

const YEAR = 365.25 * 86_400_000;

const personWithData = async () => {
  const staff = await createStaff({ name: 'Ada Lovelace', phone: '08030000000' });
  const tax = encryptValue('12345678901');
  await EmployeeProfile.create({
    staff: staff._id,
    personalEmail: 'ada@home.test',
    taxId: { enc: tax.enc, last4: '8901' },
  });
  await EmployeeDocument.create([
    {
      staff: staff._id,
      category: 'contract',
      title: 'Employment contract',
      publicId: 'docs/contract',
      resourceType: 'raw',
      visibleToEmployee: true,
    },
    {
      staff: staff._id,
      category: 'other',
      title: 'Disciplinary letter',
      publicId: 'docs/hr-only',
      resourceType: 'raw',
      visibleToEmployee: false,
    },
  ]);
  await Attendance.create({
    staff: staff._id,
    date: new Date('2026-11-02T00:00:00Z'),
    status: 'present',
  });
  await Ticket.create({
    title: 'Laptop',
    category: 'it',
    createdBy: staff._id,
    messages: [
      { senderRole: 'staff', message: 'My laptop is slow' },
      { senderRole: 'admin', message: 'Agent-only note', internal: true },
    ],
  });
  return staff;
};

describe('export my data [Phase 4]', () => {
  it('gives the person everything they can see, with identifiers readable', async () => {
    const staff = await personWithData();
    const res = await request(app)
      .get('/api/privacy/me/export')
      .set('Cookie', staffCookie(staff))
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.on('data', (c: Buffer) => (data += c.toString()));
        r.on('end', () => cb(null, data));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="my-startech-data-/,
    );
    const text = res.body as string;
    const data = JSON.parse(text);
    expect(data.account.email).toBe(staff.email);
    expect(data.profile.taxId).toBe('12345678901');
    expect(data.attendance).toHaveLength(1);
    expect(data.documents.map((d: { title: string }) => d.title)).toEqual([
      'Employment contract',
    ]);
    expect(text).not.toContain('Agent-only note');
    expect(text).not.toContain('"password"');
    expect(text).not.toContain('"organization"');
    expect(await AuditLog.countDocuments({ action: 'privacy.export' })).toBe(1);
  });

  it('lets HR export someone for an access request, but not finance', async () => {
    const staff = await personWithData();
    const hr = await createStaff({ adminRole: 'hr_admin' });
    const finance = await createStaff({ adminRole: 'finance' });
    const ok = await request(app)
      .get(`/api/privacy/people/${staff._id}/export`)
      .set('Cookie', staffCookie(hr));
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).toContain('Disciplinary letter');
    const denied = await request(app)
      .get(`/api/privacy/people/${staff._id}/export`)
      .set('Cookie', staffCookie(finance));
    expect(denied.status).toBe(403);
  });
});

describe('data requests [Phase 4]', () => {
  it('goes from the person to HR and back, audited', async () => {
    const staff = await createStaff();
    const hr = await createStaff({ adminRole: 'hr_admin' });
    const made = await request(app)
      .post('/api/privacy/me/requests')
      .set('Cookie', staffCookie(staff))
      .send({ type: 'correction', details: 'My date of birth is wrong' });
    expect(made.status).toBe(201);
    const due = new Date(made.body.request.dueAt).getTime() - Date.now();
    expect(Math.round(due / 86_400_000)).toBe(30);

    const list = await request(app)
      .get('/api/privacy/requests')
      .set('Cookie', staffCookie(hr));
    expect(list.body.requests).toHaveLength(1);
    expect(list.body.requests[0].staff.email).toBe(staff.email);

    const finance = await createStaff({ adminRole: 'finance' });
    const denied = await request(app)
      .get('/api/privacy/requests')
      .set('Cookie', staffCookie(finance));
    expect(denied.status).toBe(403);

    const id = made.body.request._id;
    const decided = await request(app)
      .post(`/api/privacy/requests/${id}/decide`)
      .set('Cookie', staffCookie(hr))
      .send({ status: 'done', response: 'Corrected to 3 May 1994' });
    expect(decided.status).toBe(200);
    const again = await request(app)
      .post(`/api/privacy/requests/${id}/decide`)
      .set('Cookie', staffCookie(hr))
      .send({ status: 'refused', response: 'x' });
    expect(again.status).toBe(400);

    const mine = await request(app)
      .get('/api/privacy/me/requests')
      .set('Cookie', staffCookie(staff));
    expect(mine.body.requests[0]).toMatchObject({
      status: 'done',
      response: 'Corrected to 3 May 1994',
    });
    expect(await AuditLog.countDocuments({ action: /^privacy\.request/ })).toBe(2);
  });

  it('validates the request type', async () => {
    const staff = await createStaff();
    const res = await request(app)
      .post('/api/privacy/me/requests')
      .set('Cookie', staffCookie(staff))
      .send({ type: 'everything' });
    expect(res.status).toBe(400);
    expect(await DataRequest.countDocuments()).toBe(0);
  });
});

describe('retention: applicants [Phase 4]', () => {
  const applicant = async (email: string, stage: string, ageMonths: number) => {
    const c = await Candidate.create({
      name: `Applicant ${email}`,
      email,
      phone: '0800',
      cv: { publicId: `cv/${email}`, resourceType: 'raw' },
    });
    const a = await Application.create({
      requisition: new mongoose.Types.ObjectId(),
      candidate: c._id,
      stage,
      coverNote: 'Please hire me',
      notes: [{ text: 'Strong SQL', at: new Date() }],
    });
    const old = new Date(Date.now() - ageMonths * 30 * 86_400_000);
    await Candidate.collection.updateOne({ _id: c._id }, { $set: { updatedAt: old } });
    await Application.collection.updateOne({ _id: a._id }, { $set: { updatedAt: old } });
    return c;
  };

  it('removes details of old applicants once a day, keeping recent and open ones', async () => {
    deleted.length = 0;
    const old = await applicant('old@x.test', 'rejected', 14);
    const recent = await applicant('recent@x.test', 'rejected', 2);
    const open = await applicant('open@x.test', 'interview', 14);
    const now = new Date();

    const first = await retentionTick(now);
    expect(first).toMatchObject({ ran: true, result: { candidates: 1 } });
    expect(await retentionTick(now)).toMatchObject({ ran: false });

    const o = await Candidate.findById(old._id).lean();
    expect(o?.name).toBe('Former applicant');
    expect(o?.email).toMatch(/@anonymised\.invalid$/);
    expect(o?.phone).toBeUndefined();
    expect(o?.cv).toBeNull();
    expect(deleted).toEqual(['cv/old@x.test']);
    const app1 = await Application.findOne({ candidate: old._id }).lean();
    expect(app1?.notes).toEqual([]);
    expect(app1?.coverNote).toBeUndefined();
    expect(app1?.stage).toBe('rejected');

    expect((await Candidate.findById(recent._id).lean())?.name).toBe(
      'Applicant recent@x.test',
    );
    expect((await Candidate.findById(open._id).lean())?.name).toBe(
      'Applicant open@x.test',
    );
    expect(
      await AuditLog.countDocuments({ action: 'privacy.candidates_anonymised' }),
    ).toBe(1);
  });
});

describe('anonymising former employees [Phase 4]', () => {
  const leaver = async (yearsAgo: number) => {
    const s = await personWithData();
    await Staff.updateOne(
      { _id: s._id },
      {
        $set: {
          status: 'terminated',
          terminatedAt: new Date(Date.now() - yearsAgo * YEAR),
        },
      },
    );
    return s;
  };

  it('only after the retention period, only by a super admin, and only once', async () => {
    deleted.length = 0;
    const due = await leaver(7);
    const notDue = await leaver(2);
    const active = await createStaff();
    const hr = await createStaff({ adminRole: 'hr_admin' });

    const list = await request(app)
      .get('/api/privacy/retention')
      .set('Cookie', staffCookie(hr));
    expect(list.body.due.map((d: { _id: string }) => d._id)).toEqual([String(due._id)]);

    const go = (id: unknown, cookie = adminCookie(), body: object = { confirm: true }) =>
      request(app)
        .post(`/api/privacy/people/${id}/anonymise`)
        .set('Cookie', cookie)
        .send(body);

    expect((await go(due._id, staffCookie(hr))).status).toBe(403);
    expect((await go(due._id, adminCookie(), {})).status).toBe(400);
    expect((await go(notDue._id)).status).toBe(400);
    expect((await go(active._id)).status).toBe(400);

    const res = await go(due._id);
    expect(res.status).toBe(200);
    const after = await Staff.findById(due._id).lean();
    expect(after?.name).toMatch(/^Former employee [0-9A-F]{6}$/);
    expect(after?.email).toMatch(/@anonymised\.invalid$/);
    expect(after?.phone).toBeUndefined();
    expect(after?.anonymisedAt).toBeTruthy();
    expect(await EmployeeProfile.countDocuments({ staff: due._id })).toBe(0);
    expect(deleted.sort()).toEqual(['docs/contract', 'docs/hr-only']);
    // Statutory history stays, now pseudonymous
    expect(await Attendance.countDocuments({ staff: due._id })).toBe(1);

    const audit = await AuditLog.findOne({ action: 'privacy.anonymise' }).lean();
    expect(JSON.stringify(audit)).not.toContain('Ada Lovelace');
    expect((await go(due._id)).status).toBe(400);
  });
});

describe('logs [Phase 4: SEC-17]', () => {
  it('never write the session cookie or identifiers', async () => {
    const { default: pino } = await import('pino');
    const { LOG_REDACT } = await import('../lib/logger.js');
    const lines: string[] = [];
    const log = pino(
      { redact: { paths: LOG_REDACT, censor: '[redacted]' } },
      { write: (l: string) => lines.push(l) },
    );
    log.info({
      req: { headers: { cookie: 'session=abc' } },
      res: { headers: { 'set-cookie': ['session=SECRET.JWT; HttpOnly'] } },
      profile: { taxId: '12345678901' },
    });
    const out = lines.join('');
    expect(out).not.toContain('SECRET.JWT');
    expect(out).not.toContain('session=abc');
    expect(out).not.toContain('12345678901');
  });
});
