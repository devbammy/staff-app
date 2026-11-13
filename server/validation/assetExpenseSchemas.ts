import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { ASSET_CATEGORIES, ASSET_STATUSES, CONDITIONS } from '../models/Asset.js';
import { EXPENSE_CATEGORIES } from '../models/ExpenseClaim.js';
import { monthKey } from './payrollSchemas.js';
import { workDate } from './attendanceSchemas.js';
import { optText } from './peopleSchemas.js';

/** Assets and expenses [3.8]. */

const optDate = z
  .union([workDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));

// ---------- assets ----------

export const assetSchema = z.object({
  tag: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9-]*$/, 'Use letters, numbers and dashes')
    .optional()
    .nullable(),
  name: nonEmpty(120),
  category: z.enum(ASSET_CATEGORIES),
  make: optText(60),
  model: optText(60),
  serialNumber: optText(80),
  purchaseDate: optDate,
  cost: z.number().min(0).max(1e10).nullable().optional(),
  supplier: optText(120),
  warrantyUntil: optDate,
  condition: z.enum(CONDITIONS).default('good'),
  location: optText(120),
  notes: optText(2000),
});
export const assignSchema = z.object({ staff: objectId, note: optText(1000) });
export const returnSchema = z.object({
  condition: z.enum(CONDITIONS),
  note: optText(1000),
  to: z.enum(['in_stock', 'in_repair']).default('in_stock'),
});
export const assetStatusSchema = z.object({
  to: z.enum(ASSET_STATUSES).refine((v) => v !== 'assigned', 'Use assign instead'),
  note: optText(1000),
  condition: z.enum(CONDITIONS).optional(),
});

// ---------- expenses ----------

export const claimSchema = z.object({ title: nonEmpty(120) });
// Sent as multipart (receipt attached), so numbers arrive as strings
export const lineSchema = z.object({
  date: workDate,
  category: z.enum(EXPENSE_CATEGORIES),
  description: nonEmpty(300),
  amount: z.coerce
    .number({ invalid_type_error: 'Enter the amount' })
    .positive('Enter the amount')
    .max(100_000_000),
});
export const claimDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: optText(1000),
  payMonth: monthKey.optional().nullable(),
});
