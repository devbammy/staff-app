import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';

// Help desk schemas moved to validation/commsSchemas.ts [3.7]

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

// Multipart text fields (validated after multer has parsed the form)
export const createReportSchema = z.object({
  title: nonEmpty(200),
  department: nonEmpty(100),
  message: nonEmpty(5000),
});
