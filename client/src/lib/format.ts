// Formatting in the business timezone (Africa/Lagos), whatever the device's.
const TZ = 'Africa/Lagos';

const timeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const dateFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dayFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const shortDayFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', // work dates are stored as UTC midnight of the Lagos day
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const workDateFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const nairaFmt = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 0,
});

type DateLike = string | number | Date | null | undefined;
const d = (v: DateLike) => (v === null || v === undefined ? null : new Date(v));

/** 08:52 (24-hour, Lagos) */
export const formatTime = (v: DateLike) => (d(v) ? timeFmt.format(d(v)!) : '—');
/** 12 Jan 2030 (for instants) */
export const formatDate = (v: DateLike) => (d(v) ? dateFmt.format(d(v)!) : '—');
/** Wednesday 11 November */
export const formatLongDay = (v: DateLike) => (d(v) ? dayFmt.format(d(v)!) : '—');
/** Wed 11 Nov (for stored work dates) */
export const formatWorkDay = (v: DateLike) => (d(v) ? shortDayFmt.format(d(v)!) : '—');
/** 11 Nov 2030 (for stored work dates, e.g. leave start/end) */
export const formatWorkDate = (v: DateLike) => (d(v) ? workDateFmt.format(d(v)!) : '—');
/** ₦250,000 */
export const formatNaira = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : nairaFmt.format(n);

/** 'YYYY-MM' → 'October 2030' */
export const formatMonthKey = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
};

/** Lagos calendar parts for now (or an instant). */
export const lagosNow = (v: DateLike = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(d(v)!)
      .map((p) => [p.type, p.value]),
  );
  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    monthKey: `${parts.year}-${parts.month}`,
    hour: Number(parts.hour) % 24,
  };
};

export const greeting = () => {
  const { hour } = lagosNow();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
};

export const firstName = (name?: string) => name?.trim().split(/\s+/)[0] ?? '';

/** "3 days" for an inclusive work-date range */
export const daysBetween = (start: DateLike, end: DateLike) => {
  const s = d(start);
  const e = d(end);
  if (!s || !e) return 0;
  return Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
};

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** 'annual leave' → 'Annual leave' (sentence case, not title case) */
export const sentence = (s?: string) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';

/** Work-date range: '15 Nov 2030' for one day, else '15 Nov to 19 Nov 2030' */
export const formatRange = (start: DateLike, end: DateLike) => {
  const s = formatWorkDate(start);
  const e = formatWorkDate(end);
  if (s === e) return s;
  const [, , sy] = s.split(' ');
  const [, , ey] = e.split(' ');
  return sy === ey ? `${s.replace(` ${sy}`, '')} to ${e}` : `${s} to ${e}`;
};

/** 'today at 09:14', 'yesterday at 17:02', else '9 Nov 2030' */
export const formatWhen = (v: DateLike) => {
  const date = d(v);
  if (!date) return '—';
  const key = lagosNow(date).dateKey;
  const today = lagosNow().dateKey;
  const yesterday = lagosNow(Date.now() - 86_400_000).dateKey;
  if (key === today) return `today at ${formatTime(date)}`;
  if (key === yesterday) return `yesterday at ${formatTime(date)}`;
  return formatDate(date);
};

/** Review period: '2030-01' → 'January 2030', 'Q1-2030' → 'Q1 2030' */
export const periodLabel = (p: string) =>
  /^\d{4}-\d{2}$/.test(p) ? formatMonthKey(p) : p.replace('-', ' ');
