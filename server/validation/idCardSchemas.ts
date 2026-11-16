import { z } from 'zod';

/** Photos and ID cards [ID cards]. */

// Multipart uploads carry only the file
export const photoUploadSchema = z.object({}).strict();

export const reissueCardSchema = z.object({
  reason: z.string().trim().max(200).optional().nullable(),
});

export const markPrintedSchema = z.object({}).strict();

export const replaceCardSchema = z.object({
  reason: z.enum(['lost', 'damaged', 'stolen', 'other']),
  details: z.string().trim().max(1000).optional().nullable(),
});

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
/** ?ids=a,b,c for the batch sheet */
export const sheetQuerySchema = z.object({
  ids: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(objectId).min(1).max(45)),
});
