import mongoose from 'mongoose';
import Staff from '../models/Staff.js';
import { SESSION_COOKIE, signSession } from '../services/authService.js';

let seq = 0;

export const createStaff = (overrides: Record<string, unknown> = {}) => {
  seq += 1;
  return Staff.create({
    name: `Staff ${seq}`,
    email: `staff${seq}@test.local`,
    password: 'password123',
    role: 'staff',
    salary: 100000,
    ...overrides,
  });
};

/** A session cookie for this person (as /api/auth/login would set). */
export const staffCookie = (staff: { _id: unknown }) =>
  `${SESSION_COOKIE}=${signSession(String(staff._id))}`;

/**
 * The super admin account seeded before every test (tests/setup.ts), with
 * the ADMIN_EMAIL from vitest.config.ts.
 */
export const TEST_ADMIN_ID = new mongoose.Types.ObjectId('0000000000000000000000ad');
export const adminCookie = () =>
  `${SESSION_COOKIE}=${signSession(String(TEST_ADMIN_ID))}`;
