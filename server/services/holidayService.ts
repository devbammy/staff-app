import type { Request } from 'express';
import Holiday from '../models/Holiday.js';
import { AppError } from '../lib/errors.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { excuseAbsencesForHoliday } from './attendanceService.js';

/**
 * Public holidays [3.2]. Nigeria's fixed-date holidays and the Easter
 * holidays can be added for a year in one go. Islamic holidays (Eid al-Fitr,
 * Eid al-Adha, Mawlid) depend on the moon sighting and the Federal
 * Government's announcement, so HR adds those by hand, as well as any
 * replacement Monday when a holiday falls on a weekend.
 */

/** Easter Sunday (Gregorian), anonymous algorithm. Returns a UTC date. */
export const easterSunday = (year: number): Date => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
};

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const plusDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000);

export const nigerianHolidays = (year: number) => {
  const easter = easterSunday(year);
  return [
    { date: utc(year, 1, 1), name: 'New Year’s Day' },
    { date: plusDays(easter, -2), name: 'Good Friday' },
    { date: plusDays(easter, 1), name: 'Easter Monday' },
    { date: utc(year, 5, 1), name: 'Workers’ Day' },
    { date: utc(year, 6, 12), name: 'Democracy Day' },
    { date: utc(year, 10, 1), name: 'Independence Day' },
    { date: utc(year, 12, 25), name: 'Christmas Day' },
    { date: utc(year, 12, 26), name: 'Boxing Day' },
  ];
};

/** Add a holiday; for a past day, clear that day's absences and penalties. */
export const addHoliday = async (req: Request, date: Date, name: string) =>
  withTransaction(async (session) => {
    if (await Holiday.exists({ date }).session(session)) {
      throw new AppError('There’s already a holiday on that day');
    }
    const [holiday] = await Holiday.create([{ date, name }], { session });
    const excused = await excuseAbsencesForHoliday(req, date, session);
    await recordAudit(
      req,
      {
        action: 'holiday.create',
        entity: { type: 'Holiday', id: holiday._id, label: name },
        after: { date, name },
        meta: excused,
      },
      { session },
    );
    return { holiday, ...excused };
  });

/** Add the year's fixed and Easter holidays that aren't there yet. */
export const seedNigerianHolidays = async (req: Request, year: number) => {
  const added: string[] = [];
  for (const h of nigerianHolidays(year)) {
    if (await Holiday.exists({ date: h.date })) continue;
    await addHoliday(req, h.date, h.name);
    added.push(h.name);
  }
  return added;
};
