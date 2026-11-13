import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Department from '../models/Department.js';
import Staff from '../models/Staff.js';
import Announcement from '../models/Announcement.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const admin = (method, url) => request(app)[method](url).set('Cookie', adminCookie());

const createDept = (name, teamLeadId, memberIds = []) =>
  admin('post', '/api/departments').send({
    name,
    teamLeadId: String(teamLeadId),
    memberIds: memberIds.map(String),
  });

const membersOf = async (deptId) =>
  (await Department.findById(deptId)).members.map(String).sort();

describe('department membership stays consistent [BUG-14][BUG-15][BUG-17]', () => {
  it('adds the team lead as a member and syncs Staff.department', async () => {
    const lead = await createStaff({ role: 'manager' });
    const a = await createStaff();
    const res = await createDept('Eng', lead._id, [a._id]);
    expect(res.status).toBe(201);

    const id = res.body.data._id;
    expect(await membersOf(id)).toEqual([String(lead._id), String(a._id)].sort());
    expect(String((await Staff.findById(a._id)).department)).toBe(id);
  });

  it('moves a member out of their previous department', async () => {
    const l1 = await createStaff({ role: 'manager' });
    const l2 = await createStaff({ role: 'manager' });
    const a = await createStaff();
    const d1 = (await createDept('One', l1._id, [a._id])).body.data._id;
    const d2 = (await createDept('Two', l2._id, [a._id])).body.data._id;

    expect(await membersOf(d1)).toEqual([String(l1._id)]);
    expect((await membersOf(d2)).includes(String(a._id))).toBe(true);
  });

  it('unsets Staff.department for removed members', async () => {
    const lead = await createStaff({ role: 'manager' });
    const a = await createStaff();
    const id = (await createDept('Ops', lead._id, [a._id])).body.data._id;

    await admin('patch', `/api/departments/${id}/update`)
      .send({ memberIds: [] })
      .expect(200);

    expect((await Staff.findById(a._id)).department).toBeNull();
    // The lead can't be removed
    expect(await membersOf(id)).toEqual([String(lead._id)]);
  });

  it('refuses a manager leading two departments', async () => {
    const lead = await createStaff({ role: 'manager' });
    await createDept('A', lead._id);
    const res = await createDept('B', lead._id);
    expect(res.status).toBe(400);
  });

  it('refuses a non-manager team lead', async () => {
    const s = await createStaff();
    expect((await createDept('X', s._id)).status).toBe(400);
  });

  it('changing team lead makes the new lead a member', async () => {
    const l1 = await createStaff({ role: 'manager' });
    const l2 = await createStaff({ role: 'manager' });
    const id = (await createDept('Sales', l1._id)).body.data._id;
    await admin('patch', `/api/departments/${id}/make-team-lead`)
      .send({ teamLeadId: String(l2._id) })
      .expect(200);
    expect((await membersOf(id)).includes(String(l2._id))).toBe(true);
  });
});

describe('admin staff management [BUG-16][BUG-17][SEC-10][UI-08]', () => {
  it('creating staff with a department adds them to its members', async () => {
    const lead = await createStaff({ role: 'manager' });
    const id = (await createDept('HR', lead._id)).body.data._id;
    const res = await admin('post', '/api/admin/create-staff').send({
      name: 'New',
      email: 'new@test.local',
      password: 'password123',
      role: 'staff',
      department: id,
    });
    expect(res.status).toBe(201);
    expect((await membersOf(id)).includes(String(res.body._id))).toBe(true);
  });

  it("rejects role 'admin' and weak passwords", async () => {
    const base = { name: 'X', email: 'x@test.local', password: 'password123' };
    expect(
      (await admin('post', '/api/admin/create-staff').send({ ...base, role: 'admin' }))
        .status,
    ).toBe(400);
    expect(
      (
        await admin('post', '/api/admin/create-staff').send({
          ...base,
          password: 'short',
        })
      ).status,
    ).toBe(400);
  });

  it('update ignores non-whitelisted fields and never returns the hash', async () => {
    const s = await createStaff();
    const res = await admin('put', `/api/admin/update-staff/${s._id}`).send({
      name: 'Renamed',
      deductions: 99999,
      status: 'terminated',
    });
    expect(res.status).toBe(200);
    expect(res.body.staff.password).toBeUndefined();
    const saved = await Staff.findById(s._id);
    expect(saved.name).toBe('Renamed');
    expect(saved.deductions).toBe(0);
    expect(saved.status).toBe('active');
  });

  it('admin password reset is hashed', async () => {
    const s = await createStaff();
    await admin('put', `/api/admin/update-staff/${s._id}`)
      .send({ password: 'brand-new-pass1' })
      .expect(200);
    const saved = await Staff.findById(s._id);
    expect(saved.password).not.toBe('brand-new-pass1');
    expect(await saved.matchPassword('brand-new-pass1')).toBe(true);
  });

  it('blocks demoting or moving a team lead', async () => {
    const lead = await createStaff({ role: 'manager' });
    await createDept('Lead Dept', lead._id);
    const res = await admin('put', `/api/admin/update-staff/${lead._id}`).send({
      role: 'staff',
    });
    expect(res.status).toBe(400);
  });

  it('delete deactivates: record kept, login and sessions blocked, hidden from lists', async () => {
    const lead = await createStaff({ role: 'manager' });
    const s = await createStaff({ email: 'leaver@test.local' });
    const id = (await createDept('Fin', lead._id, [s._id])).body.data._id;
    const cookie = staffCookie(s);

    await admin('delete', `/api/admin/delete-staff/${s._id}`).expect(200);

    const saved = await Staff.findById(s._id);
    expect(saved.status).toBe('terminated');
    expect(await membersOf(id)).toEqual([String(lead._id)]);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'leaver@test.local', password: 'password123' });
    expect(login.status).toBe(403);

    const profile = await request(app).get('/api/staff/profile').set('Cookie', cookie);
    expect(profile.status).toBe(401);

    const list = await admin('get', '/api/admin/get-all-staff');
    expect(list.body.staff.map((x) => x._id)).not.toContain(String(s._id));
  });

  it('refuses to deactivate a team lead', async () => {
    const lead = await createStaff({ role: 'manager' });
    await createDept('Keep', lead._id);
    expect((await admin('delete', `/api/admin/delete-staff/${lead._id}`)).status).toBe(
      400,
    );
  });
});

describe('staff self-service [SEC-11][SEC-14][SEC-15]', () => {
  it('cannot change own department; password change needs the current one', async () => {
    const s = await createStaff();
    const cookie = staffCookie(s);

    await request(app)
      .put('/api/staff/update-profile')
      .set('Cookie', cookie)
      .send({ name: 'Me', department: '507f1f77bcf86cd799439011' })
      .expect(200);
    expect((await Staff.findById(s._id)).department).toBeUndefined();

    const noCurrent = await request(app)
      .put('/api/staff/update-profile')
      .set('Cookie', cookie)
      .send({ newPassword: 'another-pass-1' });
    expect(noCurrent.status).toBe(400);

    const wrong = await request(app)
      .put('/api/staff/update-profile')
      .set('Cookie', cookie)
      .send({ currentPassword: 'nope', newPassword: 'another-pass-1' });
    expect(wrong.status).toBe(400);

    await request(app)
      .put('/api/staff/update-profile')
      .set('Cookie', cookie)
      .send({ currentPassword: 'password123', newPassword: 'another-pass-1' })
      .expect(200);
    expect(await (await Staff.findById(s._id)).matchPassword('another-pass-1')).toBe(
      true,
    );
  });

  it('a demoted manager loses team-lead access immediately', async () => {
    const m = await createStaff({ role: 'manager' });
    const cookie = staffCookie(m); // token still says 'manager'
    await m.updateOne({ role: 'staff' });
    const res = await request(app).get('/api/manager/dashboard').set('Cookie', cookie);
    expect(res.status).toBe(403);
  });

  it('rejects NoSQL operator payloads at login', async () => {
    await createStaff();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: { $gt: '' }, password: 'password123' });
    expect(res.status).toBe(400);
  });

  it('only recipients can mark an announcement read', async () => {
    const a = await createStaff();
    const b = await createStaff();
    const n = await Announcement.create({
      title: 't',
      body: 'm',
      recipients: [a._id],
      senderKind: 'hr',
    });
    const res = await request(app)
      .get(`/api/announcements/${n._id}`)
      .set('Cookie', staffCookie(b));
    expect(res.status).toBe(404);
    await request(app)
      .post(`/api/announcements/${n._id}/read`)
      .set('Cookie', staffCookie(b));
    expect((await Announcement.findById(n._id)).reads).toHaveLength(0);
  });
});
