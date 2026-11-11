import mongoose, { type ClientSession } from 'mongoose';
import { env } from '../config/env.js';

/**
 * Run `work` inside a MongoDB transaction when the deployment supports it
 * (replica sets, which includes Atlas). On a standalone server (some local
 * setups) it runs without one: callers must pass `session` to every query,
 * and the work must stay idempotent, which our money services are. [D2]
 *
 *   await withTransaction(async (session) => {
 *     await Payroll.create([doc], { session });
 *   });
 */
let transactionsSupported: boolean | undefined;

const isNoTransactionSupportError = (error: unknown): boolean => {
  const e = error as { code?: number; codeName?: string; message?: string };
  return (
    e?.code === 20 || // IllegalOperation: not a replica set member
    e?.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed/i.test(e?.message ?? '')
  );
};

export const withTransaction = async <T>(
  work: (session: ClientSession | null) => Promise<T>,
): Promise<T> => {
  if (transactionsSupported === false) return work(null);

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    transactionsSupported = true;
    return result;
  } catch (error) {
    if (transactionsSupported === undefined && isNoTransactionSupportError(error)) {
      transactionsSupported = false;
      if (!env.isTest) {
        console.warn('⚠️ MongoDB transactions unavailable; running writes without one.');
      }
      return work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

/** For tests: forget the detected capability. */
export const resetTransactionSupport = (): void => {
  transactionsSupported = undefined;
};
