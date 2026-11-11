import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { adminCookie, createStaff } from './helpers.js';

const get = (url: string) => request(app).get(url).set('Cookie', adminCookie());

describe('list endpoints: opt-in pagination, search, sort', () => {
  it('keeps the old shape when no page/limit is sent', async () => {
    await createStaff();
    await createStaff();
    const res = await get('/api/admin/get-all-staff');
    expect(res.body.staff).toHaveLength(2);
    expect(res.body.meta).toBeUndefined();
  });

  it('paginates with meta when asked', async () => {
    for (let i = 0; i < 5; i += 1) await createStaff();
    const res = await get('/api/admin/get-all-staff?page=2&limit=2');
    expect(res.body.staff).toHaveLength(2);
    expect(res.body.meta).toEqual({ page: 2, limit: 2, total: 5, pages: 3 });
    expect(res.body.count).toBe(5);
  });

  it('caps the page size', async () => {
    await createStaff();
    const res = await get('/api/admin/get-all-staff?limit=100000');
    expect(res.body.meta.limit).toBe(100);
  });

  it('searches by name or email, with regex characters treated literally', async () => {
    await createStaff({ name: 'Ada Lovelace', email: 'ada@test.local' });
    await createStaff({ name: 'Grace Hopper', email: 'grace@test.local' });
    expect((await get('/api/admin/get-all-staff?q=lovel')).body.staff).toHaveLength(1);
    expect((await get('/api/admin/get-all-staff?q=GRACE@')).body.staff).toHaveLength(1);
    expect((await get('/api/admin/get-all-staff?q=.*')).body.staff).toHaveLength(0);
  });

  it('sorts only by allow-listed fields', async () => {
    await createStaff({ name: 'Bravo', salary: 1 });
    await createStaff({ name: 'Alpha', salary: 2 });
    const byName = await get('/api/admin/get-all-staff?sort=name');
    expect(byName.body.staff.map((s) => s.name)).toEqual(['Alpha', 'Bravo']);
    const bySalaryDesc = await get('/api/admin/get-all-staff?sort=-salary');
    expect(bySalaryDesc.body.staff[0].name).toBe('Alpha');
    const ignored = await get('/api/admin/get-all-staff?sort=password');
    expect(ignored.status).toBe(200);
  });

  it('filters leaves by status', async () => {
    const res = await get('/api/leave/all?status=pending&page=1');
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(0);
  });
});
