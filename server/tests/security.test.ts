import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { adminCookie, createStaff } from './helpers.js';

describe('logout clears cookies [SEC-08][SEC-09]', () => {
  it('expires the session cookie (and any pre-2B token cookies)', async () => {
    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', adminCookie())
      .expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/session=;/);
    expect(cookie).toMatch(/adminToken=;/);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookie).toMatch(/Path=\//);
  });

  it('works even without a valid session', async () => {
    const res = await request(app).post('/api/auth/logout').expect(200);
    expect(String(res.headers['set-cookie'])).toMatch(/session=;/);
  });

  it('the legacy logins and logouts are gone [SEC-07]', async () => {
    for (const path of [
      '/api/staff/login',
      '/api/admin/login',
      '/api/staff/logout',
      '/api/admin/logout',
    ]) {
      expect((await request(app).post(path).send({})).status).toBe(404);
    }
  });
});

describe('hardening [SEC-13]', () => {
  it('health reports database connectivity as JSON', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'connected' });
  });

  it('sets security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('returns JSON for unknown API routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('returns JSON 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid JSON body');
  });

  it('rate-limits failed logins', async () => {
    await createStaff({ email: 'rl@test.local' });
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await request(app)
        .post('/api/auth/login')
        .send({ email: 'rl@test.local', password: 'wrong-password' });
    }
    expect(last.status).toBe(429);
  });

  it('validates review input [SEC-10]', async () => {
    const s = await createStaff();
    const res = await request(app)
      .post('/api/review/add')
      .set('Cookie', adminCookie())
      .send({ staffId: String(s._id), rating: 9, period: '2030-01' });
    expect(res.status).toBe(400);
  });
});
