import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import type { Model } from 'mongoose';
import Attendance from '../models/Attendance.js';
import Leave from '../models/Leave.js';
import LeaveLedger from '../models/LeaveLedger.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Task from '../models/Task.js';
import Appraisal from '../models/Appraisal.js';
import EmployeeDocument from '../models/EmployeeDocument.js';
import InboxItem from '../models/InboxItem.js';
import AuditLog from '../models/AuditLog.js';
import Ticket from '../models/Ticket.js';

/**
 * The queries that grow with headcount × days must use an index [Phase 4].
 * Shapes come from profiling the demo company (scripts/query-plans.ts).
 * Small config collections (departments, holidays, policies) are left to
 * collection scans on purpose.
 */
const day = new Date('2026-11-02T00:00:00Z');
const later = new Date('2026-11-30T00:00:00Z');
const id = new mongoose.Types.ObjectId();

const planOf = async (model: Model<never>, filter: Record<string, unknown>) => {
  await model.createIndexes();
  const explained = (await model
    .find(filter as never)
    .explain('queryPlanner')) as unknown;
  const first = Array.isArray(explained) ? explained[0] : explained;
  return JSON.stringify(
    (first as { queryPlanner: { winningPlan: unknown } }).queryPlanner.winningPlan,
  );
};

const cases: Array<[string, Model<never>, Record<string, unknown>]> = [
  [
    'attendance for a date range',
    Attendance as never,
    { date: { $gte: day, $lte: later } },
  ],
  ['overtime waiting', Attendance as never, { overtimeStatus: 'pending' }],
  ['a person’s attendance', Attendance as never, { staff: id, date: { $gte: day } }],
  ['leave queue', Leave as never, { status: 'pending' }],
  [
    'who is off',
    Leave as never,
    { status: 'approved', startDate: { $lte: later }, endDate: { $gte: day } },
  ],
  ['leave ledger for a year', LeaveLedger as never, { year: 2026 }],
  ['payroll for a month', Payroll as never, { month: '2026-11', status: 'locked' }],
  ['penalties by date', SalaryHistory as never, { date: { $gte: day, $lte: later } }],
  ['my tasks', Task as never, { assignedTo: { $in: [id] } }],
  ['my appraisals', Appraisal as never, { staff: id }],
  ['peer feedback asks', Appraisal as never, { 'peers.reviewer': id }],
  [
    'expiring documents',
    EmployeeDocument as never,
    { expiresAt: { $lte: later, $ne: null } },
  ],
  ['my inbox', InboxItem as never, { staff: id, readAt: null }],
  ['audit log by entity', AuditLog as never, { 'entity.id': id }],
  ['my tickets', Ticket as never, { createdBy: id }],
];

describe('query plans [Phase 4]', () => {
  it.each(cases)('%s uses an index', async (_name, model, filter) => {
    const plan = await planOf(model, filter);
    expect(plan).not.toContain('COLLSCAN');
    expect(plan).toContain('IXSCAN');
  });
});

describe('response compression [Phase 4]', () => {
  it('gzips large JSON lists', async () => {
    const { default: request } = await import('supertest');
    const { default: app } = await import('../app.js');
    const { adminCookie, createStaff } = await import('./helpers.js');
    for (let i = 0; i < 15; i++) await createStaff();
    const res = await request(app)
      .get('/api/admin/get-all-staff')
      .set('Cookie', adminCookie())
      .set('Accept-Encoding', 'gzip');
    expect(res.status).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.body.staff.length).toBeGreaterThanOrEqual(15);
  });
});
