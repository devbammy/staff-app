import type { Request } from 'express';
import Setting from '../models/Setting.js';
import { DEFAULT_ORGANIZATION_ID } from '../models/Organization.js';
import { AppError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';
import {
  attendanceSettingsSchema,
  clockInSettingsSchema,
  DEFAULT_WEEK,
  helpdeskSettingsSchema,
  expensesSettingsSchema,
  securitySettingsSchema,
  retentionSettingsSchema,
  idCardSettingsSchema,
  DEFAULT_RETURN_ADDRESS,
  leaveSettingsSchema,
  officeSchema,
  type Settings,
  settingsSchema,
} from '../validation/settingsSchemas.js';
import { z } from 'zod';

/** Built-in defaults: the values the app ran with before Settings existed. */
export const DEFAULT_SETTINGS: Settings = {
  attendance: {
    clockInOpens: '08:30',
    lateAfter: '09:15',
    clockInCloses: '09:30',
    absentJobAt: '10:00',
    endsAt: '17:00',
    week: DEFAULT_WEEK,
    overtimeMinMinutes: 30,
    correctionWindowDays: 30,
    penalties: { late: 500, absent: 500 },
  },
  // Zabham Plaza, NUJ Road, Lokoja (opposite the Lokoja National Museum,
  // OpenStreetMap 7.8048, 6.7407). Check on site and fine-tune in Settings.
  offices: [
    { name: 'Head office, Lokoja', lat: 7.8048, lng: 6.7407, radiusMeters: 1000 },
  ],
  leave: {
    backdatableTypes: ['sick leave', 'emergency leave'],
    maxBackdateDays: 14,
    maxRequestDays: 120,
    balancesStartYear: 2026,
  },
  clockIn: { method: 'location', networks: [] },
  helpdesk: {
    sla: {
      urgent: { response: 1, resolve: 8 },
      high: { response: 4, resolve: 24 },
      normal: { response: 8, resolve: 72 },
      low: { response: 24, resolve: 168 },
    },
    minSurveyResponses: 3,
  },
  expenses: { receiptRequiredOver: 5000, maxAgeDays: 90 },
  security: { require2faForAdmins: false },
  retention: { candidateMonths: 12, exitedYears: 6 },
  idCard: { returnAddress: DEFAULT_RETURN_ADDRESS },
};

/** 'HH:MM' → { hours, minutes } */
export const clockTime = (hhmm: string) => {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return { hours, minutes };
};

const CACHE_MS = 30_000;
let cache: { value: Settings; at: number } | null = null;

/** For tests and after writes. */
export const resetSettingsCache = (): void => {
  cache = null;
};

/** Stored sections merged over defaults; an invalid stored section falls back. */
const merge = (stored: Partial<Record<keyof Settings, unknown>>): Settings => {
  const pick = <S extends z.ZodTypeAny>(
    schema: S,
    value: unknown,
    fallback: z.output<S>,
  ): z.output<S> => {
    const r = schema.safeParse(value);
    return r.success ? r.data : fallback;
  };
  return {
    attendance: pick(
      attendanceSettingsSchema,
      stored.attendance,
      DEFAULT_SETTINGS.attendance,
    ),
    offices: pick(z.array(officeSchema).min(1), stored.offices, DEFAULT_SETTINGS.offices),
    leave: pick(leaveSettingsSchema, stored.leave, DEFAULT_SETTINGS.leave),
    clockIn: pick(clockInSettingsSchema, stored.clockIn ?? {}, DEFAULT_SETTINGS.clockIn),
    helpdesk: pick(helpdeskSettingsSchema, stored.helpdesk, DEFAULT_SETTINGS.helpdesk),
    expenses: pick(expensesSettingsSchema, stored.expenses, DEFAULT_SETTINGS.expenses),
    security: pick(securitySettingsSchema, stored.security, DEFAULT_SETTINGS.security),
    retention: pick(
      retentionSettingsSchema,
      stored.retention,
      DEFAULT_SETTINGS.retention,
    ),
    idCard: pick(idCardSettingsSchema, stored.idCard, DEFAULT_SETTINGS.idCard),
  };
};

/** Current settings (cached for 30s; writes clear the cache). */
export const getSettings = async (): Promise<Settings> => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const doc = await Setting.findOne({ organization: DEFAULT_ORGANIZATION_ID }).lean();
  const value = merge((doc?.data ?? {}) as Partial<Record<keyof Settings, unknown>>);
  cache = { value, at: Date.now() };
  return value;
};

/**
 * Replace the sections present in `patch`, validate the merged result, save,
 * and audit the change.
 */
export const updateSettings = async (
  patch: Partial<Record<keyof Settings, unknown>>,
  req: Request | null,
): Promise<Settings> => {
  const current = await getSettings();
  const next = { ...current } as Record<string, unknown>;
  for (const key of [
    'attendance',
    'offices',
    'leave',
    'clockIn',
    'helpdesk',
    'expenses',
    'security',
    'retention',
    'idCard',
  ] as const) {
    if (patch[key] !== undefined) next[key] = patch[key];
  }

  const parsed = settingsSchema.safeParse(next);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError(`${issue.path.join('.') || 'settings'}: ${issue.message}`);
  }

  await Setting.updateOne(
    { organization: DEFAULT_ORGANIZATION_ID },
    { $set: { data: parsed.data, updatedBy: req?.admin?.email } },
    { upsert: true },
  );
  resetSettingsCache();

  await recordAudit(req, {
    action: 'settings.update',
    entity: { type: 'Setting', label: Object.keys(patch).join(', ') },
    before: current,
    after: parsed.data,
  });
  return parsed.data;
};
