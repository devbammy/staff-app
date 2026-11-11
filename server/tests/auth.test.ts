import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import Staff from '../models/Staff.js';
import { ensureBootstrapAdmin, MAX_FAILED_LOGINS } from '../services/authService.js';
import { sentEmails } from '../lib/email.js';
import { createStaff } from './helpers.js';

// Many deliberate failed logins below; lift the per-IP limiter for this file
vi.stubEnv('LOGIN_RATE_LIMIT', '1000');
const { default: app } = await import('../app.js');

const cookieFrom = (res: request.Response, name: string): string | undefined =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith(`${name}=`))
    ?.split(';')[0];

const login = (email: string, password = 'password123') =>
  request(app).post('/api/auth/login').send({ email, password });

const sessionFor = async (email: string, password = 'password123') => {
  const res = await login(email, password);
  expect(res.status).toBe(200);
  return cookieFrom(res, 'session')!;
};

beforeEach(() => {
  sentEmails().length = 0;
});

describe('bootstrap admin [SEC-06]', () => {
  // tests/setup.ts seeds an admin with ADMIN_EMAIL; start from an empty DB here
  beforeEach(async () => {
    await Staff.deleteMany({});
  });

  it('creates a super_admin from ADMIN_EMAIL/ADMIN_PASSWORD once', async () => {
    expect(await ensureBootstrapAdmin()).toBe('created');
    expect(await ensureBootstrapAdmin()).toBe('exists');
    const admin = await Staff.findOne({ email: process.env.ADMIN_EMAIL });
    expect(admin.adminRole).toBe('super_admin');
    expect(admin.mustChangePassword).toBe(true);
    expect(admin.password).not.toBe(process.env.ADMIN_PASSWORD); // hashed
  });

  it('signs in through the account (hashed password), not env plaintext', async () => {
    await ensureBootstrapAdmin();
    const ok = await request(app)
      .post('/api/auth/login')
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.isAdmin).toBe(true);

    // The legacy admin login is gone [SEC-07]
    const legacy = await request(app)
      .post('/api/admin/login')
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    expect(legacy.status).toBe(404);
  });
});

describe('POST /api/auth/login + /me + logout [SEC-07]', () => {
  it('sets an httpOnly session cookie and never returns a token', async () => {
    await createStaff({ email: 'a@test.local' });
    const res = await login('a@test.local');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/); // no JWT in the body
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.isAdmin).toBe(false);
    expect(String(res.headers['set-cookie'])).toMatch(/session=.*HttpOnly/);
  });

  it('/me returns the user; logout clears the cookie', async () => {
    await createStaff({ email: 'b@test.local', name: 'Bee' });
    const session = await sessionFor('b@test.local');
    const me = await request(app).get('/api/auth/me').set('Cookie', session);
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Bee');

    const out = await request(app).post('/api/auth/logout');
    expect(String(out.headers['set-cookie'])).toMatch(/session=;/);
  });

  it('the session works on existing staff endpoints', async () => {
    await createStaff({ email: 'c@test.local' });
    const session = await sessionFor('c@test.local');
    const res = await request(app).get('/api/staff/profile').set('Cookie', session);
    expect(res.status).toBe(200);
  });

  it('uses one message for unknown email and wrong password', async () => {
    await createStaff({ email: 'd@test.local' });
    const unknown = await login('nobody@test.local');
    const wrong = await login('d@test.local', 'wrong-pass-1');
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });
});

describe('RBAC permissions', () => {
  it('hr_admin manages staff but cannot run payroll', async () => {
    const hr = await createStaff({ email: 'hr@test.local', adminRole: 'hr_admin' });
    const target = await createStaff();
    const session = await sessionFor('hr@test.local');

    const list = await request(app)
      .get('/api/admin/get-all-staff')
      .set('Cookie', session);
    expect(list.status).toBe(200);

    const payroll = await request(app)
      .post('/api/payroll/generate')
      .set('Cookie', session)
      .send({ staffId: String(target._id), month: '2030-01' });
    expect(payroll.status).toBe(403);
    expect(hr).toBeTruthy();
  });

  it('finance runs payroll but cannot create staff', async () => {
    await createStaff({ email: 'fin@test.local', adminRole: 'finance' });
    const target = await createStaff();
    const session = await sessionFor('fin@test.local');

    const payroll = await request(app)
      .post('/api/payroll/generate')
      .set('Cookie', session)
      .send({ staffId: String(target._id), month: '2030-01' });
    expect(payroll.status).toBe(201);

    const create = await request(app)
      .post('/api/admin/create-staff')
      .set('Cookie', session)
      .send({ name: 'X', email: 'x@test.local', password: 'password123' });
    expect(create.status).toBe(403);
  });

  it('a regular staff session gets no admin access', async () => {
    await createStaff({ email: 'e@test.local' });
    const session = await sessionFor('e@test.local');
    const res = await request(app).get('/api/admin/get-all-staff').set('Cookie', session);
    expect(res.status).toBe(403);
  });
});

describe('account security', () => {
  it(`locks the account after ${MAX_FAILED_LOGINS} failures, even for the right password`, async () => {
    await createStaff({ email: 'lock@test.local' });
    for (let i = 0; i < MAX_FAILED_LOGINS; i += 1) {
      expect((await login('lock@test.local', 'wrong-pass-1')).status).toBe(401);
    }
    const locked = await login('lock@test.local');
    expect(locked.status).toBe(423);
  });

  it('a successful login resets the failure count', async () => {
    await createStaff({ email: 'reset@test.local' });
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i += 1)
      await login('reset@test.local', 'nope-123');
    expect((await login('reset@test.local')).status).toBe(200);
    expect((await Staff.findOne({ email: 'reset@test.local' })).failedLoginAttempts).toBe(
      0,
    );
  });

  it('changing the password revokes older sessions but keeps this one', async () => {
    await createStaff({ email: 'pw@test.local' });
    const oldSession = await sessionFor('pw@test.local');
    // iat has 1s resolution: make sure the change happens in a later second
    await new Promise((r) => setTimeout(r, 1100));

    const res = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', oldSession)
      .send({ currentPassword: 'password123', newPassword: 'better-pass-9' });
    expect(res.status).toBe(200);
    const newSession = cookieFrom(res, 'session')!;

    expect(
      (await request(app).get('/api/auth/me').set('Cookie', oldSession)).status,
    ).toBe(401);
    expect(
      (await request(app).get('/api/auth/me').set('Cookie', newSession)).status,
    ).toBe(200);
  });

  it('enforces the password policy', async () => {
    await createStaff({ email: 'weak@test.local' });
    const session = await sessionFor('weak@test.local');
    const res = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', session)
      .send({ currentPassword: 'password123', newPassword: 'onlyletters' });
    expect(res.status).toBe(400);
  });

  it('forces a password change before anything else when required', async () => {
    await createStaff({ email: 'new@test.local', mustChangePassword: true });
    const session = await sessionFor('new@test.local');

    const blocked = await request(app).get('/api/staff/profile').set('Cookie', session);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    expect(
      (await request(app).get('/api/auth/me').set('Cookie', session)).body
        .mustChangePassword,
    ).toBe(true);

    const changed = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', session)
      .send({ currentPassword: 'password123', newPassword: 'fresh-pass-7' });
    const fresh = cookieFrom(changed, 'session')!;
    expect(
      (await request(app).get('/api/staff/profile').set('Cookie', fresh)).status,
    ).toBe(200);
  });
});

describe('password reset by email [D4]', () => {
  const tokenFromEmail = () => /token=([a-f0-9]{64})/.exec(sentEmails().at(-1)!.text)![1];

  it('emails a link, resets once, and the link cannot be reused', async () => {
    await createStaff({ email: 'forgot@test.local' });
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'forgot@test.local' });
    expect(res.status).toBe(200);
    expect(sentEmails()).toHaveLength(1);

    const token = tokenFromEmail();
    const reset = () =>
      request(app)
        .post('/api/auth/reset-password')
        .send({ token, newPassword: 'brand-new-1' });
    expect((await reset()).status).toBe(200);
    expect((await login('forgot@test.local', 'brand-new-1')).status).toBe(200);
    expect((await reset()).status).toBe(400);
  });

  it('responds the same for unknown emails and sends nothing', async () => {
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'ghost@test.local' });
    expect(res.status).toBe(200);
    expect(sentEmails()).toHaveLength(0);
  });

  it('never stores the raw token', async () => {
    await createStaff({ email: 'hash@test.local' });
    await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'hash@test.local' });
    const token = tokenFromEmail();
    const doc = await Staff.findOne({ email: 'hash@test.local' }).select(
      '+passwordResetTokenHash',
    );
    expect(doc.passwordResetTokenHash).toBeTruthy();
    expect(doc.passwordResetTokenHash).not.toBe(token);
  });
});

describe('admin role management', () => {
  const asSuper = async () => {
    await ensureBootstrapAdmin();
    const admin = await Staff.findOne({ email: process.env.ADMIN_EMAIL });
    admin.mustChangePassword = false;
    await admin.save();
    return {
      admin,
      session: await sessionFor(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD),
    };
  };

  it('a super admin can grant hr_admin; hr_admin cannot grant roles', async () => {
    const { session } = await asSuper();
    const target = await createStaff({ email: 'promote@test.local' });

    const grant = await request(app)
      .patch(`/api/admin/staff/${target._id}/admin-role`)
      .set('Cookie', session)
      .send({ adminRole: 'hr_admin' });
    expect(grant.status).toBe(200);

    const hrSession = await sessionFor('promote@test.local');
    const escalate = await request(app)
      .patch(`/api/admin/staff/${target._id}/admin-role`)
      .set('Cookie', hrSession)
      .send({ adminRole: 'super_admin' });
    expect(escalate.status).toBe(403);
  });

  it('the last super admin cannot be demoted', async () => {
    const { admin, session } = await asSuper();
    const res = await request(app)
      .patch(`/api/admin/staff/${admin._id}/admin-role`)
      .set('Cookie', session)
      .send({ adminRole: null });
    expect(res.status).toBe(400);
  });

  it('admin-created accounts must change their password on first sign-in', async () => {
    const { session } = await asSuper();
    await request(app)
      .post('/api/admin/create-staff')
      .set('Cookie', session)
      .send({ name: 'Newbie', email: 'newbie@test.local', password: 'temp-pass-1' })
      .expect(201);
    const res = await login('newbie@test.local', 'temp-pass-1');
    expect(res.body.mustChangePassword).toBe(true);
  });
});
