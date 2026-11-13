import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { PAY_ITEM_KINDS } from '../models/PayItem.js';
import { optText } from './peopleSchemas.js';

export const monthKey = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2030-01');
const naira = z.coerce.number().min(0).max(1e10);
const rate = z.coerce.number().min(0).max(1);

export const runCreateSchema = z.object({ month: monthKey });
export const sendBackSchema = z.object({ note: optText(500) });
export const lockSchema = z.object({
  paymentMethod: z.enum(['Bank Transfer', 'Cash', 'Check']).default('Bank Transfer'),
});

export const configSchema = z.object({
  effectiveFrom: monthKey,
  taxLawLabel: optText(120),
  payeBands: z
    .array(z.object({ upTo: z.union([naira, z.null()]), rate }))
    .min(1)
    .max(12),
  reliefs: z.object({
    pensionDeductible: z.boolean(),
    nhfDeductible: z.boolean(),
    rentReliefRate: rate,
    rentReliefCap: naira,
  }),
  pension: z.object({ enabled: z.boolean(), employeeRate: rate, employerRate: rate }),
  nhf: z.object({ enabled: z.boolean(), rate }),
  nsitf: z.object({ enabled: z.boolean(), employerRate: rate }),
  overtime: z.object({
    enabled: z.boolean(),
    multiplier: z.coerce.number().min(1).max(5),
    hoursPerDay: z.coerce.number().min(1).max(24),
  }),
  defaultSplit: z.object({ basic: rate, housing: rate, transport: rate }),
});

export const confirmSchema = z.object({
  note: z
    .string()
    .trim()
    .min(3, 'Say who checked them (e.g. the accountant’s name)')
    .max(500),
});

export const loanSchema = z
  .object({
    staffId: objectId,
    kind: z.enum(['loan', 'advance']),
    description: optText(200),
    principal: z.coerce.number().min(1).max(1e9),
    monthlyInstalment: z.coerce.number().min(1).max(1e9),
    startMonth: monthKey,
  })
  .refine((l) => l.monthlyInstalment <= l.principal, {
    path: ['monthlyInstalment'],
    message: 'The instalment can’t be more than the amount',
  });

export const payItemSchema = z.object({
  staffId: objectId,
  month: monthKey,
  kind: z.enum(PAY_ITEM_KINDS),
  label: nonEmpty(120),
  amount: z.coerce.number().min(0.01).max(1e9),
  taxable: z.boolean().optional(),
});

export const structureSchema = z.object({
  basic: naira,
  housing: naira,
  transport: naira,
  allowances: z
    .array(
      z.object({ name: nonEmpty(60), amount: naira, taxable: z.boolean().default(true) }),
    )
    .max(10)
    .default([]),
  annualRent: naira.default(0),
});
