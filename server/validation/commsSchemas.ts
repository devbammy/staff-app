import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { CATEGORIES } from '../models/InboxItem.js';
import { TARGET_ROLES } from '../models/Announcement.js';
import { PRIORITIES, TICKET_CATEGORIES, TICKET_STATUSES } from '../models/Ticket.js';
import { QUESTION_KINDS } from '../models/Survey.js';
import { FEEDBACK_TOPICS } from '../models/Feedback.js';
import { workDate } from './attendanceSchemas.js';
import { optText } from './peopleSchemas.js';

/** Engagement and communication [3.7]. */

const optDate = z
  .union([workDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));
// multipart sends booleans as strings
const formBool = z.preprocess(
  (v) => (v === 'true' ? true : v === 'false' ? false : v),
  z.boolean(),
);

// ---------- notification centre ----------

export const markReadSchema = z
  .object({ ids: z.array(objectId).max(200).optional(), all: z.boolean().optional() })
  .refine((v) => v.all || v.ids?.length, 'Nothing to mark');

const channel = z.object({
  inApp: z.boolean().optional(),
  email: z.boolean().optional(),
});
export const preferencesSchema = z.object({
  channels: z
    .object(Object.fromEntries(CATEGORIES.map((c) => [c, channel.optional()])))
    .partial()
    .optional(),
  showBirthday: z.boolean().optional(),
});

// ---------- announcements ----------

export const announcementSchema = z.object({
  title: nonEmpty(160),
  body: nonEmpty(10000),
  audience: z.enum(['all', 'departments', 'roles']).default('all'),
  departments: z.array(objectId).max(50).default([]),
  roles: z.array(z.enum(TARGET_ROLES)).max(3).default([]),
  requiresAck: z.boolean().default(false),
  pinned: z.boolean().default(false),
  expiresAt: optDate,
});

// ---------- policies ----------

export const policySchema = z.object({
  title: nonEmpty(160),
  summary: optText(1000),
  requiresAck: formBool.default(true),
  versionNote: optText(500),
});

// ---------- help desk ----------

export const ticketCreateSchema = z.object({
  title: nonEmpty(200),
  category: z.preprocess(
    (v) => v || undefined,
    z.enum(TICKET_CATEGORIES).default('other'),
  ),
  priority: z.preprocess((v) => v || undefined, z.enum(PRIORITIES).default('normal')),
  message: nonEmpty(5000),
});
export const ticketMessageSchema = z.object({
  message: nonEmpty(5000),
  internal: z.boolean().default(false),
});
export const ticketUpdateSchema = z
  .object({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    category: z.enum(TICKET_CATEGORIES).optional(),
    assignee: z.union([objectId, z.literal(''), z.null()]).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');

// ---------- surveys ----------

export const surveySchema = z.object({
  title: nonEmpty(120),
  intro: optText(1000),
  questions: z
    .array(
      z.object({
        key: z.string().trim().max(40).optional(),
        kind: z.enum(QUESTION_KINDS),
        text: nonEmpty(300),
        options: z.array(z.string().trim().max(80)).max(10).optional(),
        required: z.boolean().optional(),
      }),
    )
    .min(1, 'Add at least one question')
    .max(20),
  anonymous: z.boolean().default(true),
  audience: z.enum(['all', 'departments']).default('all'),
  departments: z.array(objectId).max(50).default([]),
  closesAt: optDate,
});
export const surveyAnswerSchema = z.object({
  answers: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(40),
        value: z.union([z.number(), z.string().max(2000)]),
      }),
    )
    .max(20),
});

// ---------- anonymous feedback ----------

export const feedbackSchema = z.object({
  topic: z.enum(FEEDBACK_TOPICS).default('other'),
  message: nonEmpty(4000),
});
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{8}$/, 'Enter the 8-character code you were given');
export const feedbackLookupSchema = z.object({ code });
export const feedbackSenderReplySchema = z.object({ code, message: nonEmpty(4000) });
export const feedbackHrReplySchema = z.object({
  message: z.string().trim().max(4000).default(''),
  close: z.boolean().default(false),
});
