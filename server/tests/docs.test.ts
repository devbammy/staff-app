import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { DOCS } from '../content/docs.js';
import { canReadDoc, docsFor } from '../services/docsService.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

/**
 * The Docs page [Phase 4]: people read the sections for what their
 * dashboard offers; super admins and HR read everything.
 */
const ids = (body: { sections: Array<{ id: string }> }) => body.sections.map((s) => s.id);

describe('docs [Phase 4]', () => {
  it('needs a session', async () => {
    const res = await request(app).get('/api/docs');
    expect(res.status).toBe(401);
  });

  it('gives staff their own screens only', async () => {
    const staff = await createStaff({ employmentType: 'full_time' });
    const res = await request(app).get('/api/docs').set('Cookie', staffCookie(staff));
    expect(res.status).toBe(200);
    expect(res.body.fullAccess).toBe(false);
    const got = ids(res.body);
    expect(got).toEqual(expect.arrayContaining(['sign-in', 'today', 'leave', 'pay']));
    // Not a team lead, not an admin, not on timesheets
    for (const hidden of ['team-approvals', 'admin-payroll', 'how-payroll', 'timesheet'])
      expect(got).not.toContain(hidden);
    expect(res.body.groups).not.toContain('Administration');
    expect(res.body.groups).not.toContain('Leading a team');
    // Who can read a section is never sent
    expect(res.body.sections[0]).not.toHaveProperty('audience');
    expect(JSON.stringify(res.body)).not.toContain('Payroll runs');
  });

  it('adds team lead and timesheet sections when they apply', async () => {
    const lead = await createStaff({ role: 'manager', employmentType: 'contract' });
    const res = await request(app).get('/api/docs').set('Cookie', staffCookie(lead));
    const got = ids(res.body);
    expect(got).toEqual(expect.arrayContaining(['team-approvals', 'timesheet']));
    expect(got).not.toContain('admin-roles');
  });

  it('gives finance its own admin screens, not HR’s', async () => {
    const finance = await createStaff({ adminRole: 'finance' });
    const res = await request(app).get('/api/docs').set('Cookie', staffCookie(finance));
    const got = ids(res.body);
    expect(res.body.fullAccess).toBe(false);
    expect(got).toEqual(
      expect.arrayContaining([
        'admin-roles',
        'admin-payroll',
        'admin-expenses',
        'how-payroll',
        'admin-hiring-approve',
      ]),
    );
    for (const hidden of [
      'admin-settings',
      'admin-privacy',
      'admin-hiring',
      'team-approvals',
    ])
      expect(got).not.toContain(hidden);
  });

  it('gives HR and super admins every section', async () => {
    const hr = await createStaff({ adminRole: 'hr_admin' });
    for (const cookie of [staffCookie(hr), adminCookie()]) {
      const res = await request(app).get('/api/docs').set('Cookie', cookie);
      expect(res.body.fullAccess).toBe(true);
      expect(ids(res.body)).toEqual(DOCS.map((s) => s.id));
    }
  });

  it('keeps self-service docs from the system admin account but not admin docs', () => {
    const system = { role: 'admin' as const, adminRole: 'finance' as const };
    expect(canReadDoc(system, 'employee')).toBe(false);
    expect(canReadDoc(system, 'everyone')).toBe(true);
    expect(canReadDoc(system, { permission: 'payroll:manage' })).toBe(true);
  });

  it('has unique ids and a known group for every section', async () => {
    const { DOC_GROUPS } = await import('../content/docs.js');
    expect(new Set(DOCS.map((s) => s.id)).size).toBe(DOCS.length);
    for (const s of DOCS) expect(DOC_GROUPS).toContain(s.group);
    // Every person gets at least the getting-started sections
    expect(docsFor({ role: 'siwes', adminRole: null }).length).toBeGreaterThan(5);
  });
});
