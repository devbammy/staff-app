import type { ClientSession } from 'mongoose';
import Counter from '../models/Counter.js';
import { DEFAULT_ORGANIZATION_ID } from '../models/Organization.js';

/**
 * Permanent staff numbers [ID cards]: STO-0001, STO-0002, ... Given out
 * once by an atomic counter and never reused, even after someone leaves.
 */
export const STAFF_NUMBER_PREFIX = 'STO';
const KEY = 'staffNumber';

export const formatStaffNumber = (n: number) =>
  `${STAFF_NUMBER_PREFIX}-${String(n).padStart(4, '0')}`;

/** The number part of STO-0042, or 0 for anything else. */
export const staffNumberValue = (value: string | null | undefined) => {
  const m = /^[A-Z]+-(\d+)$/.exec(value ?? '');
  return m ? Number(m[1]) : 0;
};

export const nextStaffNumber = async (session: ClientSession | null = null) => {
  const counter = await Counter.findOneAndUpdate(
    { organization: DEFAULT_ORGANIZATION_ID, key: KEY },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session, setDefaultsOnInsert: true },
  );
  return formatStaffNumber(counter.seq);
};

/** Move the counter forward to at least `n` (after numbering existing staff). */
export const raiseStaffNumberCounter = async (n: number) => {
  await Counter.updateOne(
    { organization: DEFAULT_ORGANIZATION_ID, key: KEY },
    { $max: { seq: n } },
    { upsert: true },
  );
};
