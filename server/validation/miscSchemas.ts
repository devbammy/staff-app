import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';

export const createTicketSchema = z.object({
  title: nonEmpty(200),
  // The form may send '' when nothing is picked
  category: z.preprocess(
    (v) => v || undefined,
    z.enum(['displeasure', 'idea', 'feedback', 'technical', 'others']).default('others'),
  ),
  message: nonEmpty(5000),
});

// senderRole is never accepted from the client [SEC-05]
export const replyTicketSchema = z.object({
  message: nonEmpty(5000),
});

export const addReviewSchema = z.object({
  staffId: objectId,
  rating: z.coerce.number().int().min(1).max(5),
  comments: z.string().trim().max(5000).optional(),
  // e.g. '2030-01' or 'Q1-2030'
  period: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}|Q[1-4]-\d{4}|\d{4})$/, 'Use YYYY-MM, Q1-YYYY or YYYY'),
});

export const generatePayrollSchema = z.object({
  staffId: objectId,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
});

export const markPaidSchema = z.object({
  paymentMethod: z.enum(['Bank Transfer', 'Cash', 'Check']).optional(),
});

// Multipart text fields (validated after multer has parsed the form)
export const createReportSchema = z.object({
  title: nonEmpty(200),
  department: nonEmpty(100),
  message: nonEmpty(5000),
});

export const ticketStatusSchema = z.object({
  status: z.enum(['open', 'resolved', 'closed']),
});
