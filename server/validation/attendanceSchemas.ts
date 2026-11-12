import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { parseWorkDate } from '../lib/time.js';
import { refineTimes, weekSchema } from './settingsSchemas.js';
import { optText } from './peopleSchemas.js';

const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM (Lagos time)');

/** 'YYYY-MM-DD' → work date */
export const workDate = z.string().transform((v, ctx) => {
  const d = parseWorkDate(v);
  if (!d) {
    ctx.addIssue({ code: 'custom', message: 'Use a date like 2030-01-31' });
    return z.NEVER;
  }
  return d;
});

// ---------- schedules ----------

const scheduleShape = z.object({
  name: nonEmpty(80),
  clockInOpens: hhmm,
  lateAfter: hhmm,
  clockInCloses: hhmm,
  absentJobAt: hhmm,
  endsAt: hhmm,
  week: weekSchema,
});

export const scheduleSchema = scheduleShape.superRefine((v, ctx) => refineTimes(v, ctx));

export const assignScheduleSchema = z.object({
  target: z.enum(['staff', 'department']),
  id: objectId,
  scheduleId: z.union([objectId, z.null()]),
});

// ---------- holidays ----------

export const holidaySchema = z.object({ date: workDate, name: nonEmpty(120) });
export const holidayRenameSchema = z.object({ name: nonEmpty(120) });
export const holidaySeedSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
});

// ---------- kiosks ----------

export const kioskSchema = z.object({ name: nonEmpty(80) });

// ---------- corrections ----------

export const correctionSchema = z
  .object({
    date: workDate,
    clockIn: hhmm.optional(),
    clockOut: hhmm.optional(),
    reason: z.string().trim().min(5, 'Say what happened (at least a few words)').max(500),
  })
  .refine((v) => v.clockIn || v.clockOut, {
    message: 'Give the clock-in or clock-out time to fix',
    path: ['clockIn'],
  })
  .refine((v) => !v.clockIn || !v.clockOut || v.clockOut > v.clockIn, {
    message: 'Clock-out must be after clock-in',
    path: ['clockOut'],
  });

export const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: optText(500),
});

// ---------- timesheets ----------

export const timesheetSchema = z.object({
  weekStart: workDate,
  entries: z
    .array(
      z.object({
        date: workDate,
        hours: z.coerce.number().min(0).max(24),
        note: optText(300),
      }),
    )
    .max(7),
  submit: z.boolean().default(false),
});
