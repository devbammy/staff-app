import { afterEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import { resetTransactionSupport, withTransaction } from '../lib/transactions.js';
import { adminCookie, createStaff } from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
  resetTransactionSupport();
});

describe('withTransaction [D2]', () => {
  it('rolls back every write when the work throws', async () => {
    const s = await createStaff();
    await expect(
      withTransaction(async (session) => {
        await Payroll.create(
          [{ staff: s._id, month: '2030-01', baseSalary: 1, netSalary: 1 }],
          { session },
        );
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await Payroll.countDocuments()).toBe(0);
  });

  it('falls back to running without a session on a standalone server', async () => {
    vi.spyOn(mongoose, 'startSession').mockResolvedValue({
      withTransaction: async () => {
        throw Object.assign(
          new Error('Transaction numbers are only allowed on a replica set'),
          {
            code: 20,
          },
        );
      },
      endSession: async () => {},
    } as never);

    const seen: unknown[] = [];
    const result = await withTransaction(async (session) => {
      seen.push(session);
      return 'done';
    });
    expect(result).toBe('done');
    expect(seen).toEqual([null]);
  });
});

describe('payroll runs are race-safe [3.4]', () => {
  it('two simultaneous starts create exactly one run and one payslip each', async () => {
    await createStaff();
    const start = () =>
      request(app)
        .post('/api/payroll/runs')
        .set('Cookie', adminCookie())
        .send({ month: '2025-06' });
    const statuses = (await Promise.all([start(), start()])).map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);
    expect(await PayrollRun.countDocuments()).toBe(1);
    expect(await Payroll.countDocuments()).toBe(1);
  });
});
