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

/** Calendar parts of an instant as seen on a Lagos wall clock. */
export const lagosParts = (instant = new Date()) => {
  const s = new Date(new Date(instant).getTime() + OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1, // 1-12
    day: s.getUTCDate(),
    weekday: s.getUTCDay(), // 0 = Sunday
    hours: s.getUTCHours(),
    minutes: s.getUTCMinutes(),
  };
};

/** Work date (UTC-midnight Date of the Lagos calendar day) for an instant. */
export const workDateOf = (instant = new Date()) => {
  const p = lagosParts(instant);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
};

/** Saturday or Sunday in Lagos. Accepts an instant or a work date. */
export const isWeekend = (instant = new Date()) => {
  const { weekday } = lagosParts(instant);
  return weekday === 0 || weekday === 6;
};

/** Is this work date a Saturday or Sunday? */
export const isWeekendWorkDate = (workDate) => {
  const d = new Date(workDate).getUTCDay();
  return d === 0 || d === 6;
};

/** The instant at Lagos wall-clock HH:MM on a given work date. */
export const lagosTimeOn = (workDate, hours, minutes = 0) =>
  new Date(new Date(workDate).getTime() + (hours * 60 + minutes) * 60000 - OFFSET_MS);

/** Inclusive [start, end] bounds for querying a single stored work date. */
export const workDateBounds = (workDate) => {
  const start = new Date(workDate);
  return { start, end: new Date(start.getTime() + DAY_MS - 1) };
};

/** Next calendar work date. */
export const addDays = (workDate, n) =>
  new Date(new Date(workDate).getTime() + n * DAY_MS);

/**
 * Parse 'YYYY-MM-DD' into a work date. Returns null when invalid.
 * Also accepts full ISO strings (only the date part is used).
 */
export const parseWorkDate = (value) => {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
};

/** 'YYYY-MM' key for a work date or instant. */
export const monthKeyOf = (workDate) => {
  const d = new Date(workDate);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * Parse 'YYYY-MM' into { start, end, monthStart } work-date bounds, where
 * monthStart is the value stored in SalaryHistory.month. Returns null if invalid.
 */
export const parseMonthKey = (value) => {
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
export const monthBounds = (year, month) =>
  parseMonthKey(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`);

/** First day of the month containing a work date (SalaryHistory.month value). */
export const monthStartOf = (workDate) => {
  const d = new Date(workDate);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};
