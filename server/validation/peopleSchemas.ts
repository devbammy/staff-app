import { z } from 'zod';
import { nonEmpty, objectId, optionalDate } from '../middleware/validate.js';
import { EMPLOYMENT_TYPES } from '../models/Staff.js';
import { MARITAL_STATUSES } from '../models/EmployeeProfile.js';
import { EXIT_REASONS } from '../models/EmploymentEvent.js';
import { DOCUMENT_CATEGORIES } from '../models/EmployeeDocument.js';
import { passwordRule } from './authSchemas.js';

/** Optional text where '' or null clears the value. */
export const optText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v === '' ? null : v));

const optEmail = z
  .union([z.string().trim().toLowerCase().email(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));

/** Optional identifier: digits/letters only after removing spaces. */
const optIdentifier = (pattern: RegExp, message: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === 'string' ? v.replace(/\s+/g, '') : v))
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v == null || pattern.test(v), message);

export const managerRef = z
  .union([objectId, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));

// ---------- employment details on Staff ----------

export const employmentFields = {
  jobTitle: optText(120),
  grade: optText(40),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
  startDate: optionalDate,
  probationEndDate: optionalDate,
  manager: managerRef,
  workLocation: optText(120),
};

// ---------- personal and statutory profile ----------

const contact = z.object({
  name: nonEmpty(120),
  relationship: optText(60),
  phone: z.string().trim().min(5, 'Enter a phone number').max(30),
});

export const profileInputShape = {
  dateOfBirth: optionalDate.refine(
    (d) => d == null || d.getTime() < Date.now(),
    'Date of birth must be in the past',
  ),
  maritalStatus: z.enum(MARITAL_STATUSES).nullable().optional(),
  nationality: optText(80),
  stateOfOrigin: optText(80),
  personalEmail: optEmail,
  address: z
    .object({ line: optText(200), city: optText(80), state: optText(80) })
    .nullable()
    .optional(),
  emergencyContacts: z.array(contact).max(3, 'Up to 3 emergency contacts').optional(),
  nextOfKin: contact
    .extend({ address: optText(200) })
    .nullable()
    .optional(),
  bank: z
    .object({
      bankName: optText(80),
      accountName: optText(120),
      // NUBAN: 10 digits
      accountNumber: optIdentifier(/^\d{10}$/, 'Account number must be 10 digits'),
    })
    .nullable()
    .optional(),
  pension: z
    .object({
      pfa: optText(120),
      rsaPin: optIdentifier(
        /^PEN\d{12}$/i,
        'RSA PIN looks like PEN followed by 12 digits',
      ),
    })
    .nullable()
    .optional(),
  taxId: optIdentifier(/^[A-Za-z0-9-]{6,20}$/, 'Enter a valid tax ID (TIN)'),
  nhfNumber: optIdentifier(/^[A-Za-z0-9-]{4,20}$/, 'Enter a valid NHF number'),
};

const hasSomething = (v: Record<string, unknown>) =>
  Object.entries(v).some(([k, val]) => k !== 'note' && val !== undefined);

export const profileUpdateSchema = z
  .object(profileInputShape)
  .refine(hasSomething, 'Nothing to update');

export type ProfileInput = z.infer<typeof profileUpdateSchema>;

export const changeRequestSchema = z
  .object({ ...profileInputShape, note: optText(500) })
  .refine(hasSomething, 'Nothing to change');

export const reviewNoteSchema = z.object({ note: optText(500) });

// ---------- employment events ----------

const base = { effectiveDate: optionalDate, note: optText(1000) };

export const employmentEventSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('confirmed'), ...base }),
    z.object({
      type: z.literal('probation_extended'),
      ...base,
      probationEndDate: optionalDate.refine((d) => d != null, 'Choose the new end date'),
    }),
    z.object({
      type: z.literal('promoted'),
      ...base,
      jobTitle: optText(120),
      grade: optText(40),
      salary: z.coerce.number().min(0).max(1e10).optional(),
    }),
    z.object({
      type: z.literal('transferred'),
      ...base,
      department: managerRef,
      manager: managerRef,
      workLocation: optText(120),
    }),
    z.object({
      type: z.literal('salary_change'),
      ...base,
      salary: z.coerce.number().min(0).max(1e10),
    }),
    z.object({
      type: z.literal('suspended'),
      ...base,
      note: z.string().trim().min(3, 'Give the reason').max(1000),
    }),
    z.object({ type: z.literal('reinstated'), ...base }),
    z.object({ type: z.literal('exited'), ...base, exitReason: z.enum(EXIT_REASONS) }),
    z.object({ type: z.literal('rejoined'), ...base }),
  ])
  .superRefine((v, ctx) => {
    const changes = (keys: string[]) =>
      keys.some((k) => (v as Record<string, unknown>)[k] !== undefined);
    if (v.type === 'promoted' && !changes(['jobTitle', 'grade', 'salary'])) {
      ctx.addIssue({ code: 'custom', message: 'Change the title, grade or salary' });
    }
    if (v.type === 'transferred' && !changes(['department', 'manager', 'workLocation'])) {
      ctx.addIssue({
        code: 'custom',
        message: 'Change the department, manager or location',
      });
    }
  });

export type EmploymentEventInput = z.infer<typeof employmentEventSchema>;

// ---------- documents ----------

const formBoolean = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => v === true || v === 'true');

export const documentUploadSchema = z.object({
  category: z.enum(DOCUMENT_CATEGORIES),
  title: nonEmpty(160),
  expiresAt: optionalDate,
  visibleToEmployee: formBoolean.default(false),
});

export const documentUpdateSchema = z
  .object({
    category: z.enum(DOCUMENT_CATEGORIES).optional(),
    title: nonEmpty(160).optional(),
    expiresAt: optionalDate,
    visibleToEmployee: formBoolean.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');

// ---------- import ----------

export const importOptionsSchema = z.object({
  dryRun: formBoolean.default(true),
  temporaryPassword: passwordRule,
});
