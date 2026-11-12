import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';

// Document storage is Cloudinary in production; fake it here
vi.mock('../lib/storage.js', () => ({
  uploadPrivateFile: vi.fn(async () => ({
    publicId: 'employee-documents/fake',
    resourceType: 'raw',
    format: 'pdf',
    bytes: 1234,
  })),
  signedDownloadUrl: vi.fn(() => 'https://files.test/signed?expires=1'),
}));

const { default: app } = await import('../app.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: Department } = await import('../models/Department.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { default: Attendance } = await import('../models/Attendance.js');
const { default: EmploymentEvent } = await import('../models/EmploymentEvent.js');
const { decryptValue, encryptValue, maskValue } = await import('../lib/crypto.js');
const { runAutoAbsent } = await import('../utils/autoAbsentJob.js');
const { createStaff, staffCookie } = await import('./helpers.js');

const asCookie = (s: { _id: unknown }) => staffCookie(s);
const raw = (collection: string) => mongoose.connection.db!.collection(collection);

let hr: Awaited<ReturnType<typeof createStaff>>;
let finance: Awaited<ReturnType<typeof createStaff>>;
let person: Awaited<ReturnType<typeof createStaff>>;

beforeEach(async () => {
  hr = await createStaff({ adminRole: 'hr_admin' });
  finance = await createStaff({ adminRole: 'finance' });
  person = await createStaff({ name: 'Ada Person' });
});

describe('field encryption', () => {
  it('round-trips, masks, and rejects tampered ciphertext', () => {
    const v = encryptValue('0123456789');
    expect(v.enc).not.toContain('0123456789');
    expect(v.last4).toBe('6789');
    expect(maskValue(v)).toBe('•••• 6789');
    expect(decryptValue(v)).toBe('0123456789');
    const parts = v.enc.split(':');
    parts[3] = Buffer.from('tampered!!').toString('base64');
    expect(() => decryptValue({ ...v, enc: parts.join(':') })).toThrow();
  });
});

describe('employee profile [3.1]', () => {
  const details = {
    dateOfBirth: '1994-03-02',
    maritalStatus: 'single',
    address: { line: '12 Adeola Odeku St', city: 'Lagos', state: 'Lagos' },
    emergencyContacts: [
      { name: 'Bisi Person', relationship: 'Sister', phone: '08030000000' },
    ],
    bank: { bankName: 'GTBank', accountName: 'Ada Person', accountNumber: '0123456789' },
    pension: { pfa: 'Stanbic IBTC Pension', rsaPin: 'PEN123456789012' },
    taxId: '12345678-0001',
  };

  it('stores identifiers encrypted, shows them masked, and audits without them', async () => {
    const put = await request(app)
      .put(`/api/people/${person._id}/profile`)
      .set('Cookie', asCookie(hr))
      .send(details);
    expect(put.status).toBe(200);
    expect(put.body.profile.bank.accountNumber).toBe('•••• 6789');

    const stored = JSON.stringify(
      await raw('employeeprofiles').findOne({ staff: person._id }),
    );
    expect(stored).not.toContain('0123456789');
    expect(stored).not.toContain('PEN123456789012');

    const audit = await AuditLog.findOne({ action: 'profile.update' }).lean();
    expect(JSON.stringify(audit)).not.toContain('0123456789');
    expect(audit!.meta).toMatchObject({
      fields: expect.arrayContaining(['bank', 'taxId']),
    });

    const masked = await request(app)
      .get(`/api/people/${person._id}/profile`)
      .set('Cookie', asCookie(hr));
    expect(masked.body.profile).toMatchObject({
      revealed: false,
      taxId: '•••• 0001',
      pension: { pfa: 'Stanbic IBTC Pension', rsaPin: '•••• 9012' },
      address: { city: 'Lagos' },
    });
  });

  it('merges nested objects and clears with null', async () => {
    const url = `/api/people/${person._id}/profile`;
    await request(app).put(url).set('Cookie', asCookie(hr)).send(details).expect(200);
    const res = await request(app)
      .put(url)
      .set('Cookie', asCookie(hr))
      .send({ bank: { bankName: 'Access Bank' }, taxId: null });
    expect(res.body.profile.bank).toEqual({
      bankName: 'Access Bank',
      accountName: 'Ada Person',
      accountNumber: '•••• 6789',
    });
    expect(res.body.profile.taxId).toBeNull();
  });

  it('reveals only with staff:sensitive, and records who looked', async () => {
    await request(app)
      .put(`/api/people/${person._id}/profile`)
      .set('Cookie', asCookie(hr))
      .send(details)
      .expect(200);

    const shown = await request(app)
      .get(`/api/people/${person._id}/profile?reveal=1`)
      .set('Cookie', asCookie(finance));
    expect(shown.status).toBe(200);
    expect(shown.body.profile.bank.accountNumber).toBe('0123456789');
    expect(await AuditLog.countDocuments({ action: 'profile.reveal' })).toBe(1);

    // Plain staff can't read anyone's profile
    const other = await createStaff();
    const denied = await request(app)
      .get(`/api/people/${person._id}/profile`)
      .set('Cookie', asCookie(other));
    expect(denied.status).toBe(403);
  });

  it('validates Nigerian identifiers', async () => {
    const res = await request(app)
      .put(`/api/people/${person._id}/profile`)
      .set('Cookie', asCookie(hr))
      .send({ bank: { accountNumber: '12345' } });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/10 digits/);
  });
});

describe('self-service change requests [3.1]', () => {
  it('goes to HR, applies on approval, and one is pending at a time', async () => {
    const create = await request(app)
      .post('/api/people/me/change-requests')
      .set('Cookie', asCookie(person))
      .send({
        bank: { bankName: 'Kuda', accountNumber: '9876543210' },
        note: 'New bank',
      });
    expect(create.status).toBe(201);
    expect(create.body.request.changes.bank.accountNumber).toBe('•••• 3210');

    const again = await request(app)
      .post('/api/people/me/change-requests')
      .set('Cookie', asCookie(person))
      .send({ nationality: 'Nigerian' });
    expect(again.status).toBe(409);

    // Nothing applied yet
    const before = await request(app)
      .get('/api/people/me/profile')
      .set('Cookie', asCookie(person));
    expect(before.body.profile.bank).toBeNull();

    const queue = await request(app)
      .get('/api/people/change-requests')
      .set('Cookie', asCookie(hr));
    expect(queue.body.requests).toHaveLength(1);
    expect(JSON.stringify(queue.body)).not.toContain('9876543210');

    const id = create.body.request._id;
    await request(app)
      .post(`/api/people/change-requests/${id}/approve`)
      .set('Cookie', asCookie(hr))
      .send({})
      .expect(200);

    const after = await request(app)
      .get('/api/people/me/profile')
      .set('Cookie', asCookie(person));
    expect(after.body.profile.bank).toMatchObject({
      bankName: 'Kuda',
      accountNumber: '9876543210', // their own details, unmasked
    });

    const twice = await request(app)
      .post(`/api/people/change-requests/${id}/approve`)
      .set('Cookie', asCookie(hr))
      .send({});
    expect(twice.status).toBe(404);
  });

  it('can be rejected or cancelled, and staff cannot approve', async () => {
    const r1 = await request(app)
      .post('/api/people/me/change-requests')
      .set('Cookie', asCookie(person))
      .send({ nationality: 'Ghanaian' });
    const forbidden = await request(app)
      .post(`/api/people/change-requests/${r1.body.request._id}/approve`)
      .set('Cookie', asCookie(person))
      .send({});
    expect(forbidden.status).toBe(403);

    await request(app)
      .post(`/api/people/change-requests/${r1.body.request._id}/reject`)
      .set('Cookie', asCookie(hr))
      .send({ note: 'Please bring your passport' })
      .expect(200);

    const r2 = await request(app)
      .post('/api/people/me/change-requests')
      .set('Cookie', asCookie(person))
      .send({ nationality: 'Nigerian' });
    expect(r2.status).toBe(201);
    await request(app)
      .post(`/api/people/me/change-requests/${r2.body.request._id}/cancel`)
      .set('Cookie', asCookie(person))
      .expect(200);

    const mine = await request(app)
      .get('/api/people/me/change-requests')
      .set('Cookie', asCookie(person));
    expect(mine.body.requests.map((r: { status: string }) => r.status).sort()).toEqual([
      'cancelled',
      'rejected',
    ]);
    const me = await request(app)
      .get('/api/people/me/profile')
      .set('Cookie', asCookie(person));
    expect(me.body.profile.nationality).toBeNull();
  });
});

describe('employment lifecycle [3.1]', () => {
  const event = (id: unknown, body: Record<string, unknown>) =>
    request(app).post(`/api/people/${id}/events`).set('Cookie', asCookie(hr)).send(body);

  it('a new hire on probation gets a hired event, then is confirmed and promoted', async () => {
    const created = await request(app)
      .post('/api/admin/create-staff')
      .set('Cookie', asCookie(hr))
      .send({
        name: 'New Hire',
        email: 'new.hire@test.local',
        password: 'Temp-pass1',
        salary: 200000,
        jobTitle: 'Junior developer',
        startDate: '2026-01-05',
        probationEndDate: '2026-07-05',
        employmentType: 'full_time',
      });
    expect(created.status).toBe(201);
    const id = created.body._id;
    expect((await Staff.findById(id))!.employmentStage).toBe('probation');
    expect(await EmploymentEvent.countDocuments({ staff: id, type: 'hired' })).toBe(1);

    await event(id, { type: 'confirmed', effectiveDate: '2026-07-05' }).expect(201);
    const promoted = await event(id, {
      type: 'promoted',
      jobTitle: 'Developer',
      salary: 300000,
      note: 'Strong first year',
    });
    expect(promoted.status).toBe(201);

    const staff = (await Staff.findById(id))!;
    expect(staff).toMatchObject({
      employmentStage: 'confirmed',
      jobTitle: 'Developer',
      salary: 300000,
    });

    const history = await request(app)
      .get(`/api/people/${id}/events`)
      .set('Cookie', asCookie(hr));
    expect(history.body.events.map((e: { type: string }) => e.type)).toEqual([
      'promoted',
      'confirmed',
      'hired',
    ]);
    expect(history.body.events[0].changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'salary', from: 200000, to: 300000 }),
      ]),
    );
    expect(await AuditLog.countDocuments({ action: 'employment.promoted' })).toBe(1);
  });

  it('rejects future dates, no-op changes and confirming someone not on probation', async () => {
    expect(
      (
        await event(person._id, {
          type: 'salary_change',
          salary: 1,
          effectiveDate: '2099-01-01',
        })
      ).status,
    ).toBe(400);
    expect(
      (await event(person._id, { type: 'salary_change', salary: person.salary })).body
        .message,
    ).toBe('Nothing changed');
    expect((await event(person._id, { type: 'confirmed' })).status).toBe(400);
  });

  it('suspension stops clock-in and absence penalties until reinstated', async () => {
    await event(person._id, { type: 'suspended', note: 'Investigation' }).expect(201);

    const clock = await request(app)
      .post('/api/attendance/clock-in')
      .set('Cookie', asCookie(person))
      .send({ lat: 6.4, lng: 3.4 });
    expect(clock.status).toBe(403);
    expect(clock.body.message).toMatch(/suspended/);

    // A Monday, after the absence cut-off
    await runAutoAbsent(new Date('2030-01-07T11:00:00+01:00'));
    expect(await Attendance.exists({ staff: person._id })).toBeNull();

    // Only reinstatement (or exit) while suspended
    expect((await event(person._id, { type: 'promoted', jobTitle: 'X' })).status).toBe(
      400,
    );
    await event(person._id, { type: 'reinstated' }).expect(201);
    expect((await Staff.findById(person._id))!.employmentStage).toBe('confirmed');

    // Their own history leaves out HR's notes
    const mine = await request(app)
      .get('/api/people/me/events')
      .set('Cookie', asCookie(person));
    expect(mine.body.events.map((e: { type: string }) => e.type)).toEqual([
      'reinstated',
      'suspended',
    ]);
    expect(JSON.stringify(mine.body)).not.toContain('Investigation');
  });

  it('transfers move department membership and reject reporting loops', async () => {
    const lead = await createStaff({ role: 'manager' });
    const dept = await Department.create({
      name: 'Design',
      teamLead: lead._id,
      members: [lead._id],
    });
    await Staff.updateOne({ _id: lead._id }, { department: dept._id });

    await event(person._id, {
      type: 'transferred',
      department: String(dept._id),
      manager: String(lead._id),
    }).expect(201);
    expect((await Department.findById(dept._id))!.members.map(String)).toContain(
      String(person._id),
    );

    const loop = await event(lead._id, {
      type: 'transferred',
      manager: String(person._id),
    });
    expect(loop.status).toBe(400);
    expect(loop.body.message).toMatch(/reports to this person/);
  });

  it('exit deactivates and only rejoining is allowed afterwards', async () => {
    await event(person._id, { type: 'exited', exitReason: 'resignation' }).expect(201);
    expect((await Staff.findById(person._id))!.status).toBe('terminated');
    expect((await event(person._id, { type: 'promoted', jobTitle: 'X' })).status).toBe(
      400,
    );
    await event(person._id, { type: 'rejoined' }).expect(201);
    expect((await Staff.findById(person._id))!.status).toBe('active');
  });
});

describe('directory and org chart [3.1]', () => {
  it('uses the explicit manager, else the department team lead', async () => {
    const lead = await createStaff({ role: 'manager', name: 'Lead' });
    const dept = await Department.create({
      name: 'Ops',
      teamLead: lead._id,
      members: [lead._id, person._id],
    });
    await Staff.updateMany(
      { _id: { $in: [lead._id, person._id] } },
      { department: dept._id },
    );
    const other = await createStaff({ manager: person._id });

    const res = await request(app)
      .get('/api/people/directory')
      .set('Cookie', asCookie(other));
    expect(res.status).toBe(200);
    const byId = new Map(res.body.people.map((p: { _id: string }) => [p._id, p]));
    expect(byId.get(String(person._id))).toMatchObject({
      managerId: String(lead._id),
      managerSource: 'team_lead',
    });
    expect(byId.get(String(lead._id))).toMatchObject({ managerId: null });
    expect(byId.get(String(other._id))).toMatchObject({
      managerId: String(person._id),
      managerSource: 'explicit',
    });
    // No salaries or contact numbers in the directory
    expect(JSON.stringify(res.body)).not.toMatch(/salary|phone/);
  });
});

describe('document vault [3.1]', () => {
  const upload = (shared: boolean, expiresAt = '') =>
    request(app)
      .post(`/api/people/${person._id}/documents`)
      .set('Cookie', asCookie(hr))
      .field('category', 'id')
      .field('title', 'International passport')
      .field('expiresAt', expiresAt)
      .field('visibleToEmployee', String(shared))
      .attach('file', Buffer.from('%PDF-1.4 fake'), {
        filename: 'passport.pdf',
        contentType: 'application/pdf',
      });

  it('HR uploads; the person downloads only what is shared with them', async () => {
    const hidden = await upload(false);
    expect(hidden.status).toBe(201);
    expect(hidden.body.document.publicId).toBeUndefined();
    const shared = await upload(true);

    const mine = await request(app)
      .get('/api/people/me/documents')
      .set('Cookie', asCookie(person));
    expect(mine.body.documents).toHaveLength(1);

    const own = await request(app)
      .get(`/api/people/documents/${shared.body.document._id}/download`)
      .set('Cookie', asCookie(person));
    expect(own.body.url).toMatch(/^https:\/\/files\.test/);
    const notShared = await request(app)
      .get(`/api/people/documents/${hidden.body.document._id}/download`)
      .set('Cookie', asCookie(person));
    expect(notShared.status).toBe(404);
    // Finance can't open the vault
    const fin = await request(app)
      .get(`/api/people/${person._id}/documents`)
      .set('Cookie', asCookie(finance));
    expect(fin.status).toBe(403);

    await request(app)
      .post(`/api/people/documents/${shared.body.document._id}/archive`)
      .set('Cookie', asCookie(hr))
      .expect(200);
    const afterArchive = await request(app)
      .get(`/api/people/documents/${shared.body.document._id}/download`)
      .set('Cookie', asCookie(person));
    expect(afterArchive.status).toBe(404);
    expect(
      await AuditLog.countDocuments({
        action: { $in: ['document.upload', 'document.archive'] },
      }),
    ).toBe(3);
  });

  it('flags documents expiring soon and probation ending', async () => {
    const soon = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
    await upload(false, soon).expect(201);
    await Staff.updateOne(
      { _id: person._id },
      {
        employmentStage: 'probation',
        probationEndDate: new Date(Date.now() + 5 * 864e5),
      },
    );
    const res = await request(app).get('/api/people/alerts').set('Cookie', asCookie(hr));
    expect(res.body.documents).toHaveLength(1);
    expect(res.body.probation.map((p: { name: string }) => p.name)).toEqual([
      'Ada Person',
    ]);
    expect(res.body.changeRequests).toBe(0);
    // Finance sees no document or change-request alerts
    const fin = await request(app)
      .get('/api/people/alerts')
      .set('Cookie', asCookie(finance));
    expect(fin.body.documents).toBeNull();
  });
});

describe('bulk import and export [3.1]', () => {
  const csv = (body: string) => Buffer.from(body, 'utf8');
  const importFile = (file: Buffer, dryRun: boolean, name = 'people.csv') =>
    request(app)
      .post('/api/people/import')
      .set('Cookie', asCookie(hr))
      .field('dryRun', String(dryRun))
      .field('temporaryPassword', 'Welcome-2026')
      .attach('file', file, { filename: name, contentType: 'text/csv' });

  beforeEach(async () => {
    await Department.create({ name: 'Engineering', teamLead: hr._id, members: [hr._id] });
  });

  it('dry-runs, reports every row problem, and creates nothing when any row fails', async () => {
    const file = csv(
      [
        'Name,Email,Role,Department,Start date,Manager email,Phone,Salary',
        'Chidi Obi,chidi@test.local,staff,Engineering,06/01/2026,funke@test.local,08031234567,"₦250,000"',
        'Funke Adeyemi,funke@test.local,team lead,Engineering,2026-01-05,,08030000001,400000',
        `Dup,${person.email},staff,,,,,`,
        'Bad,bad@test.local,boss,Nowhere,31/02/2026,,,',
      ].join('\n'),
    );
    const res = await importFile(file, false);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ applied: false, total: 4, valid: 2, failed: 2 });
    const bad = res.body.rows.find(
      (r: { email: string }) => r.email === 'bad@test.local',
    );
    expect(bad.errors.join(' ')).toMatch(/Role must be/);
    expect(bad.errors.join(' ')).toMatch(/real date/);
    expect(await Staff.exists({ email: 'chidi@test.local' })).toBeNull();
  });

  it('creates everyone with departments, managers, hire events and forced password change', async () => {
    const file = csv(
      [
        'Name,Email,Role,Department,Start date,Manager email,Phone,Salary,Probation end date',
        'Chidi Obi,chidi@test.local,staff,engineering,06/01/2026,funke@test.local,08031234567,"₦250,000",2026-07-06',
        'Funke Adeyemi,funke@test.local,team lead,Engineering,2026-01-05,,08030000001,400000,',
      ].join('\r\n'),
    );
    const preview = await importFile(file, true);
    expect(preview.body).toMatchObject({ applied: false, valid: 2, failed: 0 });

    const res = await importFile(file, false);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ applied: true, created: 2 });

    const chidi = (await Staff.findOne({ email: 'chidi@test.local' }))!;
    const funke = (await Staff.findOne({ email: 'funke@test.local' }))!;
    expect(chidi).toMatchObject({
      phone: '08031234567', // leading zero kept
      salary: 250000,
      mustChangePassword: true,
      employmentStage: 'probation',
    });
    expect(String(chidi.manager)).toBe(String(funke._id));
    expect(chidi.startDate!.toISOString()).toBe('2026-01-06T00:00:00.000Z');
    expect(await chidi.matchPassword('Welcome-2026')).toBe(true);
    expect(
      (await Department.findOne({ name: 'Engineering' }))!.members.map(String),
    ).toContain(String(chidi._id));
    expect(await EmploymentEvent.countDocuments({ type: 'hired' })).toBe(2);
    expect(
      await AuditLog.countDocuments({ action: 'staff.create', 'meta.via': 'import' }),
    ).toBe(2);
  });

  it('rejects files without the required columns', async () => {
    const res = await importFile(csv('Full name,Mail\nA,b@c.d'), true);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Name/);
  });

  it('exports CSV and XLSX with formulas neutralised', async () => {
    await Staff.updateOne({ _id: person._id }, { jobTitle: '=HYPERLINK("x")' });
    const res = await request(app)
      .get('/api/people/export?format=csv')
      .set('Cookie', asCookie(hr))
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.on('data', (c: Buffer) => (data += c.toString('utf8')));
        r.on('end', () => cb(null, data));
      });
    expect(res.status).toBe(200);
    const text = res.body as string;
    expect(text.split('\r\n')[0]).toContain('Name,Email,Role,Department');
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    // HR has payroll:read, so the salary column is included
    expect(text.split('\r\n')[0]).toContain('Salary');

    const xlsx = await request(app)
      .get('/api/people/export?format=xlsx')
      .set('Cookie', asCookie(hr));
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
  });
});
