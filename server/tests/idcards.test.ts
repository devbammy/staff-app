import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

// A real image, so PDFs can embed the "photo"
const here = path.dirname(fileURLToPath(import.meta.url));
const IMAGE = fs.readFileSync(path.join(here, '../assets/logo.png'));

vi.mock('../lib/storage.js', () => ({
  uploadPrivateImage: vi.fn(async () => ({
    publicId: `staff-photos/p${Math.random().toString(36).slice(2)}`,
    resourceType: 'image',
    format: 'jpg',
    bytes: 2048,
  })),
  fetchImage: vi.fn(async () => IMAGE),
  deletePrivateFile: vi.fn(async () => true),
  uploadPrivateFile: vi.fn(),
  signedDownloadUrl: vi.fn(() => 'https://files.test/x'),
}));

const { default: app } = await import('../app.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: IdCard } = await import('../models/IdCard.js');
const { default: Asset } = await import('../models/Asset.js');
const { default: Ticket } = await import('../models/Ticket.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { default: Department } = await import('../models/Department.js');
const storage = await import('../lib/storage.js');
const { clearPhotoCache } = await import('../services/photoService.js');
const { numberExistingStaff } = await import('../services/staffNumberService.js');
const { nextStaffNumber } = await import('../lib/staffNumber.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

beforeEach(() => {
  clearPhotoCache();
  vi.mocked(storage.deletePrivateFile).mockClear();
});

const hire = async (overrides: Record<string, unknown> = {}) => {
  const lead = await createStaff({ role: 'manager' });
  const dept = await Department.create({
    name: `Engineering ${Math.random()}`,
    teamLead: lead._id,
  });
  const res = await request(app)
    .post('/api/admin/create-staff')
    .set('Cookie', adminCookie())
    .send({
      name: 'Ngozi Eze',
      email: `ngozi${Math.random().toString(36).slice(2)}@startech.test`,
      password: 'Welcome123',
      jobTitle: 'Product designer',
      department: String(dept._id),
      ...overrides,
    });
  expect(res.status).toBe(201);
  // As if they'd already chosen their own password
  await Staff.updateOne({ _id: res.body._id }, { mustChangePassword: false });
  return (await Staff.findById(res.body._id))!;
};

const hr = () => createStaff({ adminRole: 'hr_admin' });
const tokenOf = async (staffId: unknown) =>
  (await IdCard.findOne({ staff: staffId, status: 'active' }))!.token;

describe('staff numbers [ID cards]', () => {
  it('gives each new person the next number, never twice', async () => {
    const people = await Promise.all(Array.from({ length: 8 }, () => createStaff()));
    const numbers = people.map((p) => p.staffNumber!).sort();
    expect(new Set(numbers).size).toBe(8);
    expect(numbers[0]).toMatch(/^STO-\d{4}$/);
    // The system admin row has none
    expect((await Staff.findOne({ role: 'admin' }))!.staffNumber).toBeUndefined();
  });

  it('numbers people added before numbers existed, by start date', async () => {
    const raw = Staff.collection;
    await raw.insertMany([
      {
        name: 'Later',
        email: 'later@x.test',
        role: 'staff',
        startDate: new Date('2024-05-01'),
      },
      {
        name: 'Earlier',
        email: 'earlier@x.test',
        role: 'staff',
        startDate: new Date('2021-01-04'),
      },
    ]);
    const existing = await createStaff(); // already STO-0001
    expect(await numberExistingStaff()).toBe(2);
    const byName = Object.fromEntries(
      (await Staff.find({ name: { $in: ['Earlier', 'Later'] } })).map((s) => [
        s.name,
        s.staffNumber,
      ]),
    );
    expect(existing.staffNumber).toBe('STO-0001');
    expect(byName).toEqual({ Earlier: 'STO-0002', Later: 'STO-0003' });
    // Safe to run again, and the counter continues after them
    expect(await numberExistingStaff()).toBe(0);
    expect(await nextStaffNumber()).toBe('STO-0004');
  });
});

describe('ID cards [ID cards]', () => {
  it('issues a card when someone is added, with an audit entry', async () => {
    const person = await hire();
    const card = await IdCard.findOne({ staff: person._id });
    expect(card).toMatchObject({ version: 1, status: 'active' });
    expect(card!.details).toMatchObject({
      name: 'Ngozi Eze',
      jobTitle: 'Product designer',
      staffNumber: person.staffNumber,
    });
    expect(card!.token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(await AuditLog.exists({ action: 'idcard.issue' })).toBeTruthy();

    const mine = await request(app)
      .get('/api/people/me/id-card')
      .set('Cookie', staffCookie(person));
    expect(mine.status).toBe(200);
    expect(mine.body.card).toMatchObject({ version: 1, changes: [] });
    expect(mine.body.card.verifyUrl).toContain(`/verify/${card!.token}`);
    expect(mine.body.returnAddress).toContain('Lokoja');
  });

  it('marks the card out of date when details change, until HR reissues it', async () => {
    const person = await hire();
    const oldToken = await tokenOf(person._id);
    await Staff.updateOne({ _id: person._id }, { jobTitle: 'Lead designer' });

    const view = await request(app)
      .get(`/api/people/${person._id}/id-card`)
      .set('Cookie', adminCookie());
    expect(view.body.card.changes).toEqual(['job title']);
    // Printing an out-of-date card is refused
    const pdf = await request(app)
      .get(`/api/people/${person._id}/id-card.pdf`)
      .set('Cookie', adminCookie());
    expect(pdf.status).toBe(400);
    expect(pdf.body.message).toMatch(/Reissue it first/);

    const re = await request(app)
      .post(`/api/people/${person._id}/id-card/reissue`)
      .set('Cookie', adminCookie())
      .send({ reason: 'Promotion' });
    expect(re.status).toBe(200);
    expect(re.body.card).toMatchObject({ version: 2, changes: [] });
    expect(re.body.history.map((c: { status: string }) => c.status)).toEqual([
      'active',
      'replaced',
    ]);
    // The old QR code no longer verifies; the new one does
    const old = await request(app).get(`/api/verify/${oldToken}`);
    expect(old.body.card).toEqual({ valid: false, company: expect.any(String) });
    const fresh = await request(app).get(`/api/verify/${await tokenOf(person._id)}`);
    expect(fresh.body.card).toMatchObject({
      valid: true,
      name: 'Ngozi Eze',
      jobTitle: 'Lead designer',
    });
  });

  it('only HR reissues, prints or downloads someone else’s card', async () => {
    const person = await hire();
    const other = await createStaff();
    const cookie = staffCookie(other);
    for (const [method, url] of [
      ['post', `/api/people/${person._id}/id-card/reissue`],
      ['post', `/api/people/${person._id}/id-card/printed`],
      ['get', `/api/people/${person._id}/id-card.pdf`],
      ['get', '/api/people/id-cards'],
    ] as const) {
      const res = await request(app)[method](url).set('Cookie', cookie).send({});
      expect(res.status).toBe(403);
    }
  });

  it('makes a card-sized PDF and an A4 sheet', async () => {
    const a = await hire();
    const b = await hire({ name: 'Emeka Nwosu' });
    const one = await request(app)
      .get(`/api/people/${a._id}/id-card.pdf`)
      .set('Cookie', adminCookie())
      .buffer(true);
    expect(one.status).toBe(200);
    expect(one.headers['content-type']).toBe('application/pdf');
    const text = one.body.toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    // 54 x 85.6 mm, two pages (front and back)
    expect(text).toMatch(/\/MediaBox \[0 0 153\.07\d* 242\.64\d*\]/);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(2);

    const sheet = await request(app)
      .get('/api/people/id-cards/sheet.pdf')
      .query({ ids: `${a._id},${b._id}` })
      .set('Cookie', adminCookie())
      .buffer(true);
    expect(sheet.status).toBe(200);
    const s = sheet.body.toString('latin1');
    expect(s).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    // Fronts page, then backs page
    expect(s.match(/\/Type \/Page\b/g)).toHaveLength(2);

    const bad = await request(app)
      .get('/api/people/id-cards/sheet.pdf')
      .query({ ids: 'nope' })
      .set('Cookie', adminCookie());
    expect(bad.status).toBe(400);
  });

  it('lets people download their own card', async () => {
    const person = await hire();
    const res = await request(app)
      .get('/api/people/me/id-card.pdf')
      .set('Cookie', staffCookie(person))
      .buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain(person.staffNumber!);
  });

  it('adds a printed card to the asset register, assigned to the person', async () => {
    const person = await hire();
    const res = await request(app)
      .post(`/api/people/${person._id}/id-card/printed`)
      .set('Cookie', adminCookie())
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.card.printedAt).toBeTruthy();
    const asset = await Asset.findById(res.body.card.asset);
    expect(asset).toMatchObject({ category: 'id_card', status: 'assigned' });
    expect(String(asset!.assignedTo)).toBe(String(person._id));
    expect(asset!.serialNumber).toBe(`${person.staffNumber}-V1`);

    const again = await request(app)
      .post(`/api/people/${person._id}/id-card/printed`)
      .set('Cookie', adminCookie())
      .send({});
    expect(again.status).toBe(400);
    // Printed cards leave the "to print" list
    const list = await request(app)
      .get('/api/people/id-cards')
      .set('Cookie', adminCookie());
    expect(
      list.body.cards.map((c: { staff: { _id: string } }) => c.staff._id),
    ).not.toContain(String(person._id));
  });

  it('turns the card off when someone leaves, and gives a new one if they rejoin', async () => {
    const person = await hire();
    const token = await tokenOf(person._id);
    const exit = await request(app)
      .post(`/api/people/${person._id}/events`)
      .set('Cookie', adminCookie())
      .send({ type: 'exited', exitReason: 'resignation' });
    expect(exit.status).toBe(201);
    const check = await request(app).get(`/api/verify/${token}`);
    // Not valid, and no personal details on a public page
    expect(check.body.card).toEqual({ valid: false, company: expect.any(String) });
    expect(await IdCard.findOne({ token })).toMatchObject({ status: 'revoked' });

    const back = await request(app)
      .post(`/api/people/${person._id}/events`)
      .set('Cookie', adminCookie())
      .send({ type: 'rejoined' });
    expect(back.status).toBe(201);
    expect(await IdCard.findOne({ staff: person._id, status: 'active' })).toMatchObject({
      version: 2,
    });
  });

  it('answers 404 for unknown codes', async () => {
    expect((await request(app).get('/api/verify/doesnotexist000000000')).status).toBe(
      404,
    );
    expect((await request(app).get('/api/verify/bad!')).status).toBe(404);
  });

  it('raises a help desk ticket when someone asks for a new card', async () => {
    const person = await hire();
    const res = await request(app)
      .post('/api/people/me/id-card/replace')
      .set('Cookie', staffCookie(person))
      .send({ reason: 'lost', details: 'Lost it on the bus' });
    expect(res.status).toBe(201);
    const t = await Ticket.findById(res.body.ticket._id);
    expect(t).toMatchObject({ category: 'hr', title: 'New ID card: my card is lost' });
  });
});

describe('profile photos [ID cards]', () => {
  it('lets people set their own photo, which colleagues can see', async () => {
    const person = await hire();
    const res = await request(app)
      .put('/api/people/me/photo')
      .set('Cookie', staffCookie(person))
      .attach('photo', IMAGE, { filename: 'me.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    expect(res.body.photoVersion).toBe(1);
    expect(await AuditLog.exists({ action: 'staff.photo.update' })).toBeTruthy();

    const colleague = await createStaff();
    const img = await request(app)
      .get(`/api/people/${person._id}/photo`)
      .query({ size: 's', v: 1 })
      .set('Cookie', staffCookie(colleague));
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(img.headers['cache-control']).toContain('immutable');
    // Not signed in: no photo
    expect((await request(app).get(`/api/people/${person._id}/photo`)).status).toBe(401);

    // The card now needs reissuing; the session carries only the version
    const card = await request(app)
      .get('/api/people/me/id-card')
      .set('Cookie', staffCookie(person));
    expect(card.body.card.changes).toEqual(['photo']);
    const me = await request(app).get('/api/auth/me').set('Cookie', staffCookie(person));
    expect(me.body.user.photoVersion).toBe(1);
    expect(me.body.user.photo).toBeUndefined();

    // A new photo replaces (and deletes) the old one
    await request(app)
      .put('/api/people/me/photo')
      .set('Cookie', staffCookie(person))
      .attach('photo', IMAGE, { filename: 'me2.png', contentType: 'image/png' });
    expect(storage.deletePrivateFile).toHaveBeenCalledTimes(1);
    expect((await Staff.findById(person._id))!.photo!.version).toBe(2);
  });

  it('refuses other file types and other people’s photos', async () => {
    const person = await hire();
    const wrong = await request(app)
      .put('/api/people/me/photo')
      .set('Cookie', staffCookie(person))
      .attach('photo', Buffer.from('hello'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toBe('Upload a JPG, PNG or WebP photo');

    const other = await createStaff();
    const res = await request(app)
      .put(`/api/people/${person._id}/photo`)
      .set('Cookie', staffCookie(other))
      .attach('photo', IMAGE, { filename: 'x.png', contentType: 'image/png' });
    expect(res.status).toBe(403);

    const byHr = await request(app)
      .put(`/api/people/${person._id}/photo`)
      .set('Cookie', staffCookie(await hr()))
      .attach('photo', IMAGE, { filename: 'x.png', contentType: 'image/png' });
    expect(byHr.status).toBe(200);
    const removed = await request(app)
      .delete(`/api/people/${person._id}/photo`)
      .set('Cookie', adminCookie());
    expect(removed.body.photoVersion).toBeNull();
    expect(
      (
        await request(app)
          .get(`/api/people/${person._id}/photo`)
          .set('Cookie', adminCookie())
      ).status,
    ).toBe(404);
  });

  it('shows the photo on the verify page only while the card is valid', async () => {
    const person = await hire();
    await request(app)
      .put('/api/people/me/photo')
      .set('Cookie', staffCookie(person))
      .attach('photo', IMAGE, { filename: 'me.png', contentType: 'image/png' });
    await request(app)
      .post(`/api/people/${person._id}/id-card/reissue`)
      .set('Cookie', adminCookie())
      .send({});
    const token = await tokenOf(person._id);
    const ok = await request(app).get(`/api/verify/${token}`);
    expect(ok.body.card).toMatchObject({ valid: true, photoVersion: 1 });
    expect((await request(app).get(`/api/verify/${token}/photo`)).status).toBe(200);
    await request(app)
      .post(`/api/people/${person._id}/id-card/reissue`)
      .set('Cookie', adminCookie())
      .send({});
    expect((await request(app).get(`/api/verify/${token}/photo`)).status).toBe(404);
  });

  it('includes the photo and cards in the person’s data export, without codes', async () => {
    const person = await hire();
    await request(app)
      .put('/api/people/me/photo')
      .set('Cookie', staffCookie(person))
      .attach('photo', IMAGE, { filename: 'me.png', contentType: 'image/png' });
    const res = await request(app)
      .get('/api/privacy/me/export')
      .set('Cookie', staffCookie(person))
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.on('data', (c: Buffer) => (data += c.toString()));
        r.on('end', () => cb(null, JSON.parse(data)));
      });
    expect(res.body.photo.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(res.body.idCards).toHaveLength(1);
    expect(JSON.stringify(res.body.idCards)).not.toContain('token');
    expect(res.body.account.photo).toBeUndefined();
  });
});

describe('ID card settings [ID cards]', () => {
  it('has the Lokoja return address by default and lets HR change it', async () => {
    const get = await request(app)
      .get('/api/admin/settings')
      .set('Cookie', adminCookie());
    expect(get.body.settings.idCard.returnAddress).toBe(
      'Suite 29, Zabham Plaza, along NUJ, Lokoja, Kogi State, Nigeria',
    );
    const put = await request(app)
      .put('/api/admin/settings')
      .set('Cookie', adminCookie())
      .send({ idCard: { returnAddress: 'Reception, Head office, Lokoja' } });
    expect(put.status).toBe(200);
    const person = await hire();
    const card = await request(app)
      .get('/api/people/me/id-card')
      .set('Cookie', staffCookie(person));
    expect(card.body.returnAddress).toBe('Reception, Head office, Lokoja');
  });
});
