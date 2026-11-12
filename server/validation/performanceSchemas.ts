import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { workDate } from './attendanceSchemas.js';
import { optText } from './peopleSchemas.js';

/** Performance management [3.5]. */

const optDate = z
  .union([workDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));

// ---------- templates ----------

export const templateSchema = z.object({
  name: nonEmpty(80),
  competencies: z
    .array(
      z.object({
        key: z.string().trim().max(60).optional(),
        name: nonEmpty(80),
        description: optText(300),
      }),
    )
    .min(1, 'Add at least one competency')
    .max(12, 'Up to 12 competencies'),
  selfReview: z.boolean(),
  includeGoals: z.boolean(),
  peerFeedback: z.boolean(),
});

// ---------- cycles ----------

export const cycleSchema = z
  .object({
    name: nonEmpty(80),
    kind: z.enum(['quarterly', 'annual', 'custom']),
    periodStart: workDate,
    periodEnd: workDate,
    selfDue: optDate,
    managerDue: optDate,
    template: objectId,
    departments: z.array(objectId).max(50).default([]),
  })
  .refine((v) => v.periodEnd > v.periodStart, {
    message: 'The period must end after it starts',
    path: ['periodEnd'],
  });

export const advanceSchema = z.object({ to: z.enum(['calibration', 'closed']) });

// ---------- appraisals ----------

const ratings = z
  .array(
    z.object({
      key: z.string().trim().min(1).max(60),
      rating: z.number().int().min(1).max(5),
      comment: optText(1000),
    }),
  )
  .max(12);

export const selfReviewSchema = z.object({
  ratings,
  summary: optText(4000),
  submit: z.boolean().default(false),
});

export const managerReviewSchema = selfReviewSchema.extend({
  overall: z.number().int().min(1).max(5).optional(),
});

export const calibrateSchema = z.object({
  finalRating: z.number().int().min(1).max(5),
  note: optText(1000),
});

export const peersSchema = z.object({ reviewers: z.array(objectId).min(1).max(8) });

export const peerFeedbackSchema = z.object({
  strengths: nonEmpty(2000),
  improvements: nonEmpty(2000),
});

export const acknowledgeSchema = z.object({ comment: optText(2000) });

// ---------- goals ----------

const keyResult = z.object({
  title: nonEmpty(160),
  target: z.number().positive().max(1e12),
  current: z.number().min(0).max(1e12).default(0),
  unit: optText(20),
});

export const goalSchema = z.object({
  staff: objectId.optional(),
  title: nonEmpty(160),
  description: optText(2000),
  keyResults: z.array(keyResult).max(8).default([]),
  progress: z.number().int().min(0).max(100).default(0),
  weight: z.number().int().min(0).max(100).default(1),
  dueDate: optDate,
});

export const goalUpdateSchema = goalSchema
  .omit({ staff: true })
  .partial()
  .extend({ status: z.enum(['active', 'done', 'dropped']).optional() });

// ---------- PIPs ----------

export const pipSchema = z
  .object({
    staff: objectId,
    reason: nonEmpty(2000),
    startDate: workDate,
    endDate: workDate,
    objectives: z
      .array(z.object({ title: nonEmpty(200), measure: optText(400) }))
      .min(1, 'Add at least one objective')
      .max(10),
  })
  .refine((v) => v.endDate > v.startDate, {
    message: 'The end date must be after the start',
    path: ['endDate'],
  });

export const checkInSchema = z.object({
  note: nonEmpty(2000),
  objectives: z
    .array(z.object({ id: objectId, status: z.enum(['open', 'met', 'not_met']) }))
    .max(10)
    .optional(),
});

export const closePipSchema = z
  .object({
    outcome: z.enum(['passed', 'failed', 'cancelled', 'extended']),
    note: nonEmpty(2000),
    endDate: optDate,
  })
  .refine((v) => v.outcome !== 'extended' || v.endDate, {
    message: 'Choose the new end date',
    path: ['endDate'],
  });
