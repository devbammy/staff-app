import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import Staff from '../models/Staff.js';
import AuditLog from '../models/AuditLog.js';
import { base32Decode, base32Encode, codeAt, stepOf, verifyCode } from '../lib/totp.js';
import { MAX_FAILED_LOGINS } from '../services/authService.js';
import { updateSettings } from '../services/settingsService.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

vi.stubEnv('LOGIN_RATE_LIMIT', '1000');
const { default: app } = await import('../app.js');

const cookieFrom = (res: request.Response, name: string): string | undefined =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith(`${name}=`))
    ?.split(';')[0];

/** Set up and turn on 2FA for someone; returns the secret and recovery codes. */
const turnOn = async (staff: { _id: unknown }) => {
  const cookie = staffCookie(staff);
  const setup = await request(app).post('/api/auth/2fa/setup').set('Cookie', cookie);
  expect(setup.status).toBe(200);
  const secret: string = setup.body.secret;
  // A code from the previous step, so the next sign-in can use the current one
  const enable = await request(app)
    .post('/api/auth/2fa/enable')
    .set('Cookie', cookie)
    .send({ code: codeAt(secret, stepOf() - 1) });
  expect(enable.status).toBe(200);
  return { secret, recoveryCodes: enable.body.recoveryCodes as string[], cookie };
};

const passwordStep = async (email: string) => {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'password123' });
  expect(res.status).toBe(200);
  return res;
};

describe('TOTP (RFC 6238)', () => {
  it('matches the RFC test vectors (SHA1, 8 digits)', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(codeAt(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(codeAt(secret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(codeAt(secret, Math.floor(1234567890 / 30), 8)).toBe('89005924');
    expect(codeAt(secret, Math.floor(20000000000 / 30), 8)).toBe('65353130');
  });

  it('round-trips base32 and allows one step of drift but no reuse', () => {
    const buf = Buffer.from('hello two-step');
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    const now = 1_700_000_000_000;
    const step = stepOf(now);
    expect(verifyCode(secret, codeAt(secret, step - 1), { now })).toBe(step - 1);
    expect(verifyCode(secret, codeAt(secret, step - 2), { now })).toBeNull();
    expect(
      verifyCode(secret, codeAt(secret, step), { now, lastUsedStep: step }),
    ).toBeNull();
    expect(verifyCode(secret, 'abcdef', { now })).toBeNull();
  });
});

describe('two-step sign-in [Phase 4]', () => {
  it('sets up, stores the secret encrypted and returns 10 recovery codes', async () => {
    const staff = await createStaff({ adminRole: 'hr_admin' });
    const { secret, recoveryCodes } = await turnOn(staff);
    expect(recoveryCodes).toHaveLength(10);
    const row = await Staff.findById(staff._id)
      .select('+twoFactor.secret +twoFactor.recoveryHashes')
      .lean();
    expect(row?.twoFactorEnabled).toBe(true);
    expect(row?.twoFactor?.secret).toBeTruthy();
    expect(row?.twoFactor?.secret).not.toContain(secret);
    expect(row?.twoFactor?.recoveryHashes).not.toContain(recoveryCodes[0]);
    // Never in API output
    const me = await request(app).get('/api/auth/me').set('Cookie', staffCookie(staff));
    expect(JSON.stringify(me.body)).not.toContain('recoveryHashes');
    expect(me.body.twoFactorEnabled).toBe(true);
    expect(await AuditLog.countDocuments({ action: 'auth.2fa_enable' })).toBe(1);
  });

  it('refuses a wrong code at setup', async () => {
    const staff = await createStaff();
    const cookie = staffCookie(staff);
    await request(app).post('/api/auth/2fa/setup').set('Cookie', cookie);
    const res = await request(app)
      .post('/api/auth/2fa/enable')
      .set('Cookie', cookie)
      .send({ code: '000000' });
    expect(res.status).toBe(400);
    expect((await Staff.findById(staff._id))?.twoFactorEnabled).toBe(false);
  });

  it('asks for a code after the password, then signs in', async () => {
    const staff = await createStaff({ adminRole: 'hr_admin' });
    const { secret } = await turnOn(staff);

    const first = await passwordStep(staff.email);
    expect(first.body.twoFactorRequired).toBe(true);
    expect(cookieFrom(first, 'session')).toBeUndefined();
    const challenge = cookieFrom(first, 'two_factor')!;
    expect(challenge).toBeTruthy();

    const ok = await request(app)
      .post('/api/auth/2fa/verify')
      .set('Cookie', challenge)
      .send({ code: codeAt(secret, stepOf()) });
    expect(ok.status).toBe(200);
    expect(cookieFrom(ok, 'session')).toBeTruthy();
    expect(ok.body.user.email).toBe(staff.email);

    // The same code can't be used again
    const again = await passwordStep(staff.email);
    const reuse = await request(app)
      .post('/api/auth/2fa/verify')
      .set('Cookie', cookieFrom(again, 'two_factor')!)
      .send({ code: codeAt(secret, stepOf()) });
    expect(reuse.status).toBe(401);
  });

  it('needs the challenge cookie', async () => {
    const res = await request(app).post('/api/auth/2fa/verify').send({ code: '123456' });
    expect(res.status).toBe(401);
  });

  it('accepts a recovery code once', async () => {
    const staff = await createStaff();
    const { recoveryCodes } = await turnOn(staff);
    const use = async () => {
      const first = await passwordStep(staff.email);
      return request(app)
        .post('/api/auth/2fa/verify')
        .set('Cookie', cookieFrom(first, 'two_factor')!)
        .send({ code: recoveryCodes[3].toLowerCase() });
    };
    expect((await use()).status).toBe(200);
    expect((await use()).status).toBe(401);
    expect(await AuditLog.countDocuments({ action: 'auth.2fa_recovery_used' })).toBe(1);
    const status = await request(app)
      .get('/api/auth/2fa')
      .set('Cookie', staffCookie(staff));
    expect(status.body.recoveryCodesLeft).toBe(9);
  });

  it('locks the account after repeated wrong codes', async () => {
    const staff = await createStaff();
    await turnOn(staff);
    const first = await passwordStep(staff.email);
    const challenge = cookieFrom(first, 'two_factor')!;
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      const r = await request(app)
        .post('/api/auth/2fa/verify')
        .set('Cookie', challenge)
        .send({ code: '000000' });
      expect(r.status).toBe(401);
    }
    const locked = await request(app)
      .post('/api/auth/2fa/verify')
      .set('Cookie', challenge)
      .send({ code: '000000' });
    expect(locked.status).toBe(423);
    expect((await Staff.findById(staff._id))?.lockedUntil).toBeTruthy();
  });

  it('turns off with password and code, which clears the secret', async () => {
    const staff = await createStaff();
    const { secret, cookie } = await turnOn(staff);
    const wrong = await request(app)
      .post('/api/auth/2fa/disable')
      .set('Cookie', cookie)
      .send({ password: 'nope', code: codeAt(secret, stepOf()) });
    expect(wrong.status).toBe(400);
    const res = await request(app)
      .post('/api/auth/2fa/disable')
      .set('Cookie', cookie)
      .send({ password: 'password123', code: codeAt(secret, stepOf()) });
    expect(res.status).toBe(200);
    const row = await Staff.findById(staff._id).select('+twoFactor.secret').lean();
    expect(row?.twoFactorEnabled).toBe(false);
    expect(row?.twoFactor?.secret).toBeUndefined();
    const login = await passwordStep(staff.email);
    expect(cookieFrom(login, 'session')).toBeTruthy();
  });

  it('lets a super admin reset it (roles:manage only), audited', async () => {
    const staff = await createStaff();
    await turnOn(staff);
    const hr = await createStaff({ adminRole: 'hr_admin' });
    const denied = await request(app)
      .post(`/api/admin/staff/${staff._id}/2fa/reset`)
      .set('Cookie', staffCookie(hr));
    expect(denied.status).toBe(403);
    const res = await request(app)
      .post(`/api/admin/staff/${staff._id}/2fa/reset`)
      .set('Cookie', adminCookie());
    expect(res.status).toBe(200);
    expect((await Staff.findById(staff._id))?.twoFactorEnabled).toBe(false);
    expect(await AuditLog.countDocuments({ action: 'auth.2fa_reset' })).toBe(1);
    const bad = await request(app)
      .post('/api/admin/staff/not-an-id/2fa/reset')
      .set('Cookie', adminCookie());
    expect(bad.status).toBe(404);
  });

  it('can require it for admin pages', async () => {
    const hr = await createStaff({ adminRole: 'hr_admin' });
    const before = await request(app)
      .get('/api/admin/get-all-staff')
      .set('Cookie', staffCookie(hr));
    expect(before.status).toBe(200);

    // Can't require it without having it yourself
    const refused = await request(app)
      .put('/api/admin/settings')
      .set('Cookie', adminCookie())
      .send({ security: { require2faForAdmins: true } });
    expect(refused.status).toBe(400);
    await updateSettings({ security: { require2faForAdmins: true } }, null);
    const blocked = await request(app)
      .get('/api/admin/get-all-staff')
      .set('Cookie', staffCookie(hr));
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
    // Setting it up still works while blocked
    await turnOn(hr);
    const after = await request(app)
      .get('/api/admin/get-all-staff')
      .set('Cookie', staffCookie(hr));
    expect(after.status).toBe(200);
  });
});
