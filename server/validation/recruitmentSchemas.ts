import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { EMPLOYMENT_TYPES } from '../models/Staff.js';
import { STAGES } from '../models/Application.js';
import { ITEM_OWNERS } from '../models/Checklist.js';
import { RECOMMENDATIONS } from '../models/Interview.js';
import { workDate } from './attendanceSchemas.js';
import { optText } from './peopleSchemas.js';

/** Recruitment, onboarding and offboarding [3.6]. */

const optDate = z
  .union([workDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));
const money = z.number().min(0).max(1e10);
const optId = z
  .union([objectId, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));

// ---------- requisitions ----------

export const requisitionSchema = z.object({
  title: nonEmpty(120),
  department: objectId,
  hiringManager: optId,
  headcount: z.number().int().min(1).max(50).default(1),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  grade: optText(40),
  salaryMin: money.nullable().optional(),
  salaryMax: money.nullable().optional(),
  location: optText(120),
  reason: z.enum(['new_role', 'replacement']).default('new_role'),
  justification: optText(2000),
  description: optText(8000),
  requirements: optText(4000),
});
export const createRequisitionSchema = requisitionSchema.extend({
  submit: z.boolean().default(false),
});
export const decideRequisitionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: optText(1000),
});
export const publishSchema = z.object({ public: z.boolean().default(true) });
export const requisitionStatusSchema = z.object({
  status: z.enum(['on_hold', 'closed']),
});

// ---------- candidates ----------

// Also sent as multipart fields when a CV is attached
const candidateShape = {
  name: nonEmpty(120),
  email: z.string().trim().toLowerCase().email().max(200),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+\d][\d\s-]{6,}$/, 'Use a phone number like 0803 123 4567')
    .or(z.literal(''))
    .optional()
    .transform((v) => v || null),
  profileUrl: z
    .string()
    .trim()
    .url('Use a full link, like https://linkedin.com/in/…')
    .max(300)
    .or(z.literal(''))
    .optional()
    .transform((v) => v || null),
  coverNote: optText(4000),
};
export const candidateSchema = z.object({
  ...candidateShape,
  source: z.enum(['referral', 'agency', 'direct', 'internal']).default('direct'),
});
export const publicApplySchema = z.object({
  ...candidateShape,
  // Honeypot: real people never see or fill it
  website: z.string().max(200).optional(),
});

export const stageSchema = z.object({
  stage: z.enum(STAGES),
  note: optText(1000),
});
export const noteSchema = z.object({ text: nonEmpty(2000) });

// ---------- interviews ----------

export const interviewSchema = z.object({
  title: optText(120),
  scheduledAt: z
    .string()
    .datetime({ offset: true, message: 'Choose a date and time' })
    .transform((v) => new Date(v)),
  durationMinutes: z.number().int().min(10).max(480).default(45),
  mode: z.enum(['in_person', 'video', 'phone']).default('in_person'),
  location: optText(300),
  interviewers: z.array(objectId).min(1, 'Add at least one interviewer').max(10),
});
export const scorecardSchema = z.object({
  ratings: z
    .array(z.object({ criterion: nonEmpty(80), rating: z.number().int().min(1).max(5) }))
    .min(1)
    .max(10),
  recommendation: z.enum(RECOMMENDATIONS),
  notes: optText(4000),
});

// ---------- offers ----------

export const offerSchema = z.object({
  jobTitle: nonEmpty(120),
  department: objectId,
  grade: optText(40),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  salary: money.refine((v) => v > 0, 'Enter the salary'),
  startDate: workDate,
  probationMonths: z.number().int().min(0).max(12).default(6),
  manager: optId,
  location: optText(120),
  expiresAt: optDate,
  terms: optText(4000),
});
export const offerResponseSchema = z.object({
  response: z.enum(['accepted', 'declined', 'withdrawn']),
  note: optText(1000),
});
export const hireSchema = z.object({ buddy: optId, template: optId });

// ---------- checklists ----------

export const startChecklistSchema = z.object({
  kind: z.enum(['onboarding', 'offboarding']),
  staff: objectId,
  date: workDate,
  buddy: optId,
  template: optId,
  reason: z
    .enum(['resignation', 'termination', 'contract_end', 'retirement', 'other'])
    .optional(),
});
export const tickSchema = z.object({ done: z.boolean(), note: optText(600) });
export const exitInterviewSchema = z.object({
  reasons: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  comments: optText(4000),
  wouldRecommend: z.boolean().optional(),
  wouldReturn: z.boolean().optional(),
});
export const cancelChecklistSchema = z.object({ note: optText(500) });
export const checklistTemplateSchema = z.object({
  name: nonEmpty(80),
  items: z
    .array(
      z.object({
        title: nonEmpty(160),
        description: optText(600),
        owner: z.enum(ITEM_OWNERS),
        dueOffsetDays: z.number().int().min(-90).max(180).default(0),
      }),
    )
    .min(1)
    .max(40),
});
