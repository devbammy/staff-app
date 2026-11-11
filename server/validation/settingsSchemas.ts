import { z } from 'zod';
import { LEAVE_TYPES } from '../config/leavePolicy.js';

const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM (Lagos time)');

const minutesOf = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const officeSchema = z.object({
  name: z.string().trim().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusMeters: z.number().int().min(50).max(50_000),
});

export const attendanceSettingsSchema = z
  .object({
    clockInOpens: hhmm,
    lateAfter: hhmm,
    clockInCloses: hhmm,
    absentJobAt: hhmm,
    penalties: z.object({
      late: z.number().int().min(0).max(100_000),
      absent: z.number().int().min(0).max(100_000),
    }),
  })
  .superRefine((a, ctx) => {
    const [open, late, close, job] = [
      a.clockInOpens,
      a.lateAfter,
      a.clockInCloses,
      a.absentJobAt,
    ].map(minutesOf);
    if (!(open < late)) {
      ctx.addIssue({
        code: 'custom',
        path: ['lateAfter'],
        message: 'Must be after clock-in opens',
      });
    }
    if (!(late <= close)) {
      ctx.addIssue({
        code: 'custom',
        path: ['clockInCloses'],
        message: 'Must be at or after the late time',
      });
    }
    if (!(close <= job)) {
      ctx.addIssue({
        code: 'custom',
        path: ['absentJobAt'],
        message: 'Must be at or after clock-in closes',
      });
    }
  });

export const leaveSettingsSchema = z.object({
  backdatableTypes: z.array(z.enum(LEAVE_TYPES)).max(LEAVE_TYPES.length),
  maxBackdateDays: z.number().int().min(0).max(90),
  maxRequestDays: z.number().int().min(1).max(365),
});

export const settingsSchema = z.object({
  attendance: attendanceSettingsSchema,
  offices: z.array(officeSchema).min(1, 'Keep at least one office location').max(20),
  leave: leaveSettingsSchema,
});

export type Settings = z.infer<typeof settingsSchema>;

/**
 * PUT body: any subset of sections. Each section sent is replaced whole
 * (simple and predictable), then the merged result is validated again.
 */
export const settingsUpdateSchema = z
  .object({
    attendance: z.unknown().optional(),
    offices: z.unknown().optional(),
    leave: z.unknown().optional(),
  })
  .refine((v) => v.attendance || v.offices || v.leave, 'Nothing to update');
