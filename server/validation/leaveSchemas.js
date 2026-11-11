import { z } from 'zod';
import { LEAVE_TYPES } from '../config/leavePolicy.js';
import { parseWorkDate } from '../lib/time.js';

const workDate = z
  .string()
  .transform((v, ctx) => {
    const d = parseWorkDate(v);
    if (!d) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use YYYY-MM-DD' });
      return z.NEVER;
    }
    return d;
  });

export const applyLeaveSchema = z.object({
  leaveType: z.enum(LEAVE_TYPES),
  startDate: workDate,
  endDate: workDate,
  reason: z.string().trim().max(2000).optional(),
});

export const leaveStatusSchema = z.object({
  status: z.enum(['approved', 'rejected']),
});
