// Business-time helpers. StarTech runs on Africa/Lagos: UTC+1 all year, no DST.
//
// STORAGE CONVENTION (keep it; existing data depends on it):
//   A "work date" is stored as the UTC-midnight Date of the *Lagos* calendar
//   day, e.g. Lagos 2030-01-07 → 2030-01-07T00:00:00.000Z. Attendance.date,
//   SalaryHistory.date and SalaryHistory.month all follow this convention.
//
// Never use setHours/getDay/getDate on the server: they depend on the host
// timezone. Use these helpers instead. [BUG-10]

export const LAGOS_TZ = 'Africa/Lagos';
const OFFSET_MS = 60 * 60 * 1000; // UTC+1
const DAY_MS = 24 * 60 * 60 * 1000;

/** Anything `new Date()` accepts. */
export type DateInput = Date | string | number;

export interface LagosParts {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
  /** 0 = Sunday */
  weekday: number;
  hours: number;
  minutes: number;
}

export interface MonthBounds {
  start: Date;
  end: Date;
  /** Value stored in SalaryHistory.month */
  monthStart: Date;
}

/** Calendar parts of an instant as seen on a Lagos wall clock. */
export const lagosParts = (instant: DateInput = new Date()): LagosParts => {
  const s = new Date(new Date(instant).getTime() + OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    weekday: s.getUTCDay(),
    hours: s.getUTCHours(),
    minutes: s.getUTCMinutes(),
  };
};

/** Work date (UTC-midnight Date of the Lagos calendar day) for an instant. */
export const workDateOf = (instant: DateInput = new Date()): Date => {
  const p = lagosParts(instant);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
};

/** Saturday or Sunday in Lagos. Accepts an instant. */
export const isWeekend = (instant: DateInput = new Date()): boolean => {
  const { weekday } = lagosParts(instant);
  return weekday === 0 || weekday === 6;
};

/** Is this work date a Saturday or Sunday? */
export const isWeekendWorkDate = (workDate: DateInput): boolean => {
  const d = new Date(workDate).getUTCDay();
  return d === 0 || d === 6;
};

/** The instant at Lagos wall-clock HH:MM on a given work date. */
export const lagosTimeOn = (workDate: DateInput, hours: number, minutes = 0): Date =>
  new Date(new Date(workDate).getTime() + (hours * 60 + minutes) * 60000 - OFFSET_MS);

/** Inclusive [start, end] bounds for querying a single stored work date. */
export const workDateBounds = (workDate: DateInput): { start: Date; end: Date } => {
  const start = new Date(workDate);
  return { start, end: new Date(start.getTime() + DAY_MS - 1) };
};

/** Work date n calendar days later (negative for earlier). */
/**
 * Add calendar months to a work date, clamping to the month's last day
 * (31 Jan + 1 month = 28/29 Feb). Used for probation end dates [3.6].
 */
export const addMonths = (workDate: DateInput, n: number): Date => {
  const d = new Date(workDate);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
};

export const addDays = (workDate: DateInput, n: number): Date =>
  new Date(new Date(workDate).getTime() + n * DAY_MS);

/**
 * Parse 'YYYY-MM-DD' into a work date. Returns null when invalid.
 * Also accepts full ISO strings (only the date part is used).
 */
export const parseWorkDate = (value: unknown): Date | null => {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
};

/** 'YYYY-MM' key for a work date or instant. */
export const monthKeyOf = (workDate: DateInput): string => {
  const d = new Date(workDate);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Parse 'YYYY-MM' into work-date bounds. Returns null if invalid. */
export const parseMonthKey = (value: unknown): MonthBounds | null => {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const start = new Date(Date.UTC(y, mo - 1, 1));
  const end = new Date(Date.UTC(y, mo, 1) - 1);
  return { start, end, monthStart: start };
};

/** Month bounds from numeric year + month (1-12), e.g. from query strings. */
export const monthBounds = (
  year: number | string,
  month: number | string,
): MonthBounds | null =>
  parseMonthKey(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`);

/** First day of the month containing a work date (SalaryHistory.month value). */
export const monthStartOf = (workDate: DateInput): Date => {
  const d = new Date(workDate);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

/** 'YYYY-MM' → 'March 2030' (for messages). */
export const formatMonthKey = (key: string): string => {
  const [y, m] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
};

/** Monday of the week containing a work date. */
export const weekStartOf = (workDate: DateInput): Date => {
  const d = new Date(workDate);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
};
