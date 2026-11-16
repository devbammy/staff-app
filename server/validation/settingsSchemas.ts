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

/** What a weekday is in a schedule. Index 0 = Sunday … 6 = Saturday. */
export const DAY_MODES = ['office', 'remote', 'off'] as const;
export type DayMode = (typeof DAY_MODES)[number];
export const weekSchema = z.array(z.enum(DAY_MODES)).length(7);
export const DEFAULT_WEEK: DayMode[] = [
  'off',
  'office',
  'office',
  'office',
  'office',
  'office',
  'off',
];

/** Shared rules for a set of clock-in times (settings default or a schedule). */
// Partial so it also type-checks under the tests' non-strict config
export const refineTimes = (
  a: Partial<
    Record<
      'clockInOpens' | 'lateAfter' | 'clockInCloses' | 'absentJobAt' | 'endsAt',
      string
    >
  >,
  ctx: z.RefinementCtx,
) => {
  if (
    !a.clockInOpens ||
    !a.lateAfter ||
    !a.clockInCloses ||
    !a.absentJobAt ||
    !a.endsAt
  ) {
    return;
  }
  const [open, late, close, job, ends] = [
    a.clockInOpens,
    a.lateAfter,
    a.clockInCloses,
    a.absentJobAt,
    a.endsAt,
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
  if (!(ends > close)) {
    ctx.addIssue({
      code: 'custom',
      path: ['endsAt'],
      message: 'The working day must end after clock-in closes',
    });
  }
};

export const attendanceSettingsSchema = z
  .object({
    clockInOpens: hhmm,
    lateAfter: hhmm,
    clockInCloses: hhmm,
    absentJobAt: hhmm,
    // Expected end of the working day: overtime and missed clock-outs [3.2]
    endsAt: hhmm.default('17:00'),
    // Default week for anyone without a schedule (Sun … Sat)
    week: weekSchema.default(DEFAULT_WEEK),
    // Minutes past the end of the day before it counts as overtime
    overtimeMinMinutes: z.number().int().min(0).max(600).default(30),
    // How far back staff can ask for an attendance correction
    correctionWindowDays: z.number().int().min(1).max(90).default(30),
    penalties: z.object({
      late: z.number().int().min(0).max(100_000),
      absent: z.number().int().min(0).max(100_000),
    }),
  })
  .superRefine((a, ctx) => {
    refineTimes(a, ctx);
  });

/**
 * How an office day's clock-in proves presence [SEC-12]:
 * - location: device location inside an office geofence (spoofable)
 * - network: request from an allow-listed office IP/CIDR
 * - location_or_network / location_and_network: combinations
 * A reception kiosk QR code always counts as being at the office.
 */
export const CLOCK_IN_METHODS = [
  'location',
  'network',
  'location_or_network',
  'location_and_network',
] as const;

const ipOrCidr = z
  .string()
  .trim()
  .refine((v) => {
    const [addr, bits] = v.split('/');
    const isV4 =
      /^(\d{1,3})(\.\d{1,3}){3}$/.test(addr) &&
      addr.split('.').every((n) => Number(n) <= 255);
    const isV6 = addr.includes(':') && /^[0-9a-f:.]+$/i.test(addr);
    if (!isV4 && !isV6) return false;
    if (bits === undefined) return true;
    const n = Number(bits);
    return Number.isInteger(n) && n >= 0 && n <= (isV4 ? 32 : 128);
  }, 'Use an IP address like 102.89.1.10 or a range like 102.89.1.0/24');

export const clockInSettingsSchema = z
  .object({
    method: z.enum(CLOCK_IN_METHODS).default('location'),
    networks: z.array(ipOrCidr).max(50).default([]),
  })
  .refine((c) => c.method === 'location' || c.networks.length > 0, {
    path: ['networks'],
    message: 'Add at least one office network for this method',
  });

export const leaveSettingsSchema = z.object({
  // Deprecated [3.3]: each leave type's own "backdatable" rule is used now
  backdatableTypes: z.array(z.enum(LEAVE_TYPES)).max(LEAVE_TYPES.length).default([]),
  maxBackdateDays: z.number().int().min(0).max(90),
  maxRequestDays: z.number().int().min(1).max(365),
  // Leave balances are tracked from 1 January of this year [3.3]
  balancesStartYear: z.number().int().min(2000).max(2100).default(2026),
});

const slaHours = z.object({
  // Hours (calendar time) to the first reply and to resolution
  response: z.number().min(0.25).max(720),
  resolve: z.number().min(0.5).max(2160),
});

/** Help desk deadlines by priority, and engagement privacy rules [3.7] */
export const helpdeskSettingsSchema = z
  .object({
    sla: z.object({ urgent: slaHours, high: slaHours, normal: slaHours, low: slaHours }),
    // Survey results (and each department's) are hidden below this many answers
    minSurveyResponses: z.number().int().min(3).max(50).default(3),
  })
  .refine((h) => Object.values(h.sla).every((x) => x.resolve >= x.response), {
    path: ['sla'],
    message: 'Resolution time must be at least the response time',
  });

/** Expense claim rules [3.8] */
export const expensesSettingsSchema = z.object({
  // A receipt is required for any line above this (₦); 0 = always
  receiptRequiredOver: z.number().min(0).max(10_000_000).default(5000),
  // Lines older than this many days can't be claimed
  maxAgeDays: z.number().int().min(7).max(366).default(90),
});

/** How long personal data is kept (NDPA) [Phase 4] */
export const retentionSettingsSchema = z.object({
  // Applicants who weren't hired: details removed this long after their
  // last application closed
  candidateMonths: z.number().int().min(1).max(60).default(12),
  // Former employees: listed for anonymising this long after they left
  // (payroll and tax records are kept for at least 6 years)
  exitedYears: z.number().int().min(1).max(20).default(6),
});

/** Sign-in security [Phase 4] */
export const securitySettingsSchema = z.object({
  // Admin roles must use two-step sign-in to reach admin pages
  require2faForAdmins: z.boolean().default(false),
});

/** ID cards: the "if found, return to" text on the back [ID cards] */
export const DEFAULT_RETURN_ADDRESS =
  'Suite 29, Zabham Plaza, along NUJ, Lokoja, Kogi State, Nigeria';
export const idCardSettingsSchema = z.object({
  returnAddress: z.string().trim().min(5).max(160).default(DEFAULT_RETURN_ADDRESS),
});

export const settingsSchema = z.object({
  attendance: attendanceSettingsSchema,
  offices: z.array(officeSchema).min(1, 'Keep at least one office location').max(20),
  leave: leaveSettingsSchema,
  clockIn: clockInSettingsSchema,
  helpdesk: helpdeskSettingsSchema,
  expenses: expensesSettingsSchema,
  security: securitySettingsSchema,
  retention: retentionSettingsSchema,
  idCard: idCardSettingsSchema,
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
    clockIn: z.unknown().optional(),
    helpdesk: z.unknown().optional(),
    expenses: z.unknown().optional(),
    security: z.unknown().optional(),
    retention: z.unknown().optional(),
    idCard: z.unknown().optional(),
  })
  .refine(
    (v) =>
      v.attendance ||
      v.offices ||
      v.leave ||
      v.clockIn ||
      v.helpdesk ||
      v.expenses ||
      v.security ||
      v.retention ||
      v.idCard,
    'Nothing to update',
  );
