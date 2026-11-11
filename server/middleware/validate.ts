import fs from 'fs';
import { z, type ZodIssue, type ZodTypeAny } from 'zod';
import type { RequestHandler } from 'express';
import mongoose from 'mongoose';

/**
 * Validate and *replace* req.body with the parsed result. Unknown keys are
 * stripped, so controllers only ever see whitelisted fields. [SEC-10]
 *
 *   router.post('/x', isAdmin, validate(schema), handler)
 */
const validate =
  (schema: ZodTypeAny): RequestHandler =>
  (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      // Don't leave an already-uploaded temp file behind
      if (req.file?.path) fs.unlink(req.file.path, () => {});

      const details = result.error.issues.map((i: ZodIssue) => ({
        field: i.path.join('.'),
        message: i.message,
      }));
      return res.status(400).json({
        success: false,
        message: details[0]
          ? `${details[0].field || 'body'}: ${details[0].message}`
          : 'Invalid request',
        errors: details,
      });
    }
    req.body = result.data;
    next();
  };

export default validate;

// ---------- shared field schemas ----------

export const objectId = z
  .string()
  .refine((v) => mongoose.Types.ObjectId.isValid(v), 'Invalid id');

export const nonEmpty = (max = 200) => z.string().trim().min(1).max(max);

/** Accepts 'YYYY-MM-DD' or an ISO datetime; outputs a Date. */
export const dateInput = z
  .string()
  .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid date')
  .transform((v) => new Date(v));

/** Optional date where '' or null clears the value. */
export const optionalDate = z
  .union([dateInput, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' ? null : v));
