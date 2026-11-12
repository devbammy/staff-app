import { z } from 'zod';
import { parseWorkDate } from '../lib/time.js';
import { ACCRUALS } from '../models/LeavePolicy.js';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { optText } from './peopleSchemas.js';

const workDate = z.string().transform((v, ctx) => {
  const d = parseWorkDate(v);
  if (!d) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use YYYY-MM-DD' });
    return z.NEVER;
  }
  return d;
});

/** A LeavePolicy code; checked against the active policies by the service. */
const leaveType = z.string().trim().toLowerCase().min(1).max(60);

// Sent as JSON, or as multipart form fields when a document is attached
export const applyLeaveSchema = z.object({
  leaveType,
  startDate: workDate,
  endDate: workDate,
  reason: z.string().trim().max(2000).optional(),
});

export const leaveStatusSchema = z.object({
  status: z.enum(['approved', 'rejected']),
});

export const leaveDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: optText(500),
});

export const recallSchema = z.object({ returnDate: workDate, note: optText(500) });

export const policySchema = z
  .object({
    name: nonEmpty(60),
    accrual: z.enum(ACCRUALS),
    entitlementDays: z.coerce.number().min(0).max(366),
    carryOverMax: z.coerce.number().min(0).max(366).default(0),
    carryOverExpiryMonth: z
      .union([z.coerce.number().int().min(2).max(12), z.null()])
      .default(null),
    afterProbationOnly: z.boolean().default(false),
    gender: z.enum(['any', 'female', 'male']).default('any'),
    paid: z.boolean().default(true),
    countCalendarDays: z.boolean().default(false),
    attachmentRequiredOverDays: z
      .union([z.coerce.number().int().min(0).max(366), z.null()])
      .default(null),
    backdatable: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .refine((p) => p.accrual === 'none' || p.entitlementDays > 0, {
    path: ['entitlementDays'],
    message: 'Give the yearly entitlement, or choose “not tracked”',
  });

export const adjustSchema = z.object({
  leaveType,
  days: z.coerce
    .number()
    .min(-366)
    .max(366)
    .refine((v) => v !== 0, 'Enter the days to add or take away'),
  note: z.string().trim().min(3, 'Say why (it’s kept in the record)').max(300),
});

export const staffIdQuery = objectId;
