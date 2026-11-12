import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import AuditLog from '../models/AuditLog.js';
import Payroll from '../models/Payroll.js';
import PayrollConfig from '../models/PayrollConfig.js';
import PayrollRun from '../models/PayrollRun.js';
import { createRun, submitRun } from '../services/payrollRunService.js';
import * as auditService from '../services/auditService.js';
import { diff } from '../services/auditService.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { adminCookie, createStaff } from './helpers.js';

const admin = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string) =>
  request(app)[method](url).set('Cookie', adminCookie());

describe('audit log', () => {
  it('is append-only', async () => {
    const entry = await AuditLog.create({
      action: 'x.test',
      actor: { type: 'system' },
      entity: { type: 'Test' },
    });
    await expect(
      AuditLog.updateOne({ _id: entry._id }, { action: 'changed' }),
    ).rejects.toThrow(/append-only/);
    await expect(AuditLog.deleteOne({ _id: entry._id })).rejects.toThrow(/append-only/);
  });

  it('diff keeps only changed fields and never stores password hashes', () => {
    const d = diff(
      { name: 'A', salary: 1, password: 'hash1', email: 'a@x' },
      { name: 'B', salary: 1, password: 'hash2', email: 'a@x' },
    );
    expect(d.before).toEqual({ name: 'A' });
    expect(d.after).toEqual({ name: 'B', passwordChanged: true });
    expect(JSON.stringify(d)).not.toMatch(/hash/);
  });

  it('records staff updates with before/after and the acting admin', async () => {
    const s = await createStaff({ salary: 1000 });
    await admin('put', `/api/admin/update-staff/${s._id}`)
      .send({ salary: 2000, password: 'new-pass-123' })
      .expect(200);

    const entry = await AuditLog.findOne({ action: 'staff.update' }).lean();
    expect(entry.actor).toMatchObject({ type: 'admin', email: process.env.ADMIN_EMAIL });
    expect(entry.before).toMatchObject({ salary: 1000 });
    expect(entry.after).toMatchObject({ salary: 2000, passwordChanged: true });
    expect(JSON.stringify(entry)).not.toMatch(/\$2[aby]\$/); // no bcrypt hash
  });

  it('payroll approval rolls back if its audit record cannot be written', async () => {
    await createStaff({ salary: 100000 });
    const { listConfigs } = await import('../services/payrollConfigService.js');
    await listConfigs();
    await PayrollConfig.updateMany(
      {},
      { confirmedAt: new Date(), confirmedBy: { name: 'Test' } },
    );
    const run = await createRun(null, '2025-06');
    await submitRun(null, run._id);
    vi.spyOn(auditService, 'recordAudit').mockRejectedValueOnce(new Error('audit down'));
    try {
      const res = await admin('post', `/api/payroll/runs/${run._id}/approve`);
      expect(res.status).toBe(500);
      expect((await PayrollRun.findById(run._id))?.status).toBe('review');
      expect(await Payroll.countDocuments({ locked: true })).toBe(0);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('records automatic deductions as system actions', async () => {
    const s = await createStaff();
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');
    const entry = await AuditLog.findOne({ action: 'deduction.create' }).lean();
    expect(entry.actor.type).toBe('system');
    expect(entry.after).toMatchObject({ amount: 500, reason: 'Late arrival' });
  });

  it('records failed and successful sign-ins', async () => {
    await createStaff({ email: 'audit@test.local' });
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'audit@test.local', password: 'wrong-1' });
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'audit@test.local', password: 'password123' });
    const actions = (await AuditLog.find().sort({ createdAt: 1 }).lean()).map(
      (e) => e.action,
    );
    expect(actions).toEqual(['auth.login_failed', 'auth.login']);
  });

  it('lists entries newest first with filters and pagination (audit:read)', async () => {
    const s = await createStaff();
    await admin('put', `/api/admin/update-staff/${s._id}`).send({ name: 'One' });
    await admin('put', `/api/admin/update-staff/${s._id}`).send({ name: 'Two' });
    await handleSalaryDeduction(s._id, new Date('2030-01-07'), 500, 'Late arrival');

    const page = await admin('get', '/api/admin/audit-logs?action=staff.&limit=1');
    expect(page.status).toBe(200);
    expect(page.body.entries).toHaveLength(1);
    expect(page.body.entries[0].after.name).toBe('Two');
    expect(page.body.meta).toMatchObject({ total: 2, pages: 2, page: 1 });

    const byEntity = await admin('get', `/api/admin/audit-logs?entityId=${s._id}`);
    expect(byEntity.body.meta.total).toBe(2);
  });

  it('finance cannot read the audit log', async () => {
    await createStaff({ email: 'fin2@test.local', adminRole: 'finance' });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'fin2@test.local', password: 'password123' });
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const res = await request(app).get('/api/admin/audit-logs').set('Cookie', cookie);
    expect(res.status).toBe(403);
  });
});
