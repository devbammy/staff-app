import Staff from '../models/Staff.js';
import Department from '../models/Department.js';
import WorkSchedule from '../models/WorkSchedule.js';
import Holiday from '../models/Holiday.js';
import { lagosTimeOn, workDateOf } from '../lib/time.js';
import { clockTime, getSettings } from './settingsService.js';
import type { DayMode, Settings } from '../validation/settingsSchemas.js';
import type { Id } from '../types/common.js';

/**
 * The day plan [3.2]: for a person and a work date, is it a working day
 * (office or remote), a rest day, or a public holiday, and what are the
 * clock-in times? Clock-in, the absence job, rest-day marking and penalties
 * all ask this one place.
 *
 * Schedule precedence: the person's own → their department's → the default
 * in Settings. Holidays apply to everyone.
 */
export interface Times {
  clockInOpens: string;
  lateAfter: string;
  clockInCloses: string;
  absentJobAt: string;
  endsAt: string;
}

export interface DayPlan {
  kind: 'work' | 'rest' | 'holiday';
  /** For work days */
  mode: 'office' | 'remote' | null;
  holiday: { name: string } | null;
  schedule: { id: string | null; name: string };
  times: Times;
  window: { opens: Date; late: Date; closes: Date; absentAt: Date; endsAt: Date };
}

interface ScheduleLike extends Times {
  _id?: unknown;
  name: string;
  week: DayMode[];
}

const DEFAULT_NAME = 'Standard hours';

const defaultSchedule = (settings: Settings): ScheduleLike => ({
  name: DEFAULT_NAME,
  clockInOpens: settings.attendance.clockInOpens,
  lateAfter: settings.attendance.lateAfter,
  clockInCloses: settings.attendance.clockInCloses,
  absentJobAt: settings.attendance.absentJobAt,
  endsAt: settings.attendance.endsAt,
  week: settings.attendance.week,
});

const at = (workDate: Date, hhmm: string) => {
  const { hours, minutes } = clockTime(hhmm);
  return lagosTimeOn(workDate, hours, minutes);
};

const build = (
  workDate: Date,
  schedule: ScheduleLike,
  holidayName: string | null,
): DayPlan => {
  const times: Times = {
    clockInOpens: schedule.clockInOpens,
    lateAfter: schedule.lateAfter,
    clockInCloses: schedule.clockInCloses,
    absentJobAt: schedule.absentJobAt,
    endsAt: schedule.endsAt,
  };
  // Work dates are UTC midnight of the Lagos day, so the UTC weekday is right
  const dayMode = schedule.week[workDate.getUTCDay()] ?? 'off';
  const kind = holidayName ? 'holiday' : dayMode === 'off' ? 'rest' : 'work';
  return {
    kind,
    mode: kind === 'work' ? (dayMode as 'office' | 'remote') : null,
    holiday: holidayName ? { name: holidayName } : null,
    schedule: { id: schedule._id ? String(schedule._id) : null, name: schedule.name },
    times,
    window: {
      opens: at(workDate, times.clockInOpens),
      late: at(workDate, times.lateAfter),
      closes: at(workDate, times.clockInCloses),
      absentAt: at(workDate, times.absentJobAt),
      endsAt: at(workDate, times.endsAt),
    },
  };
};

interface PersonRef {
  _id: unknown;
  schedule?: unknown;
  department?: unknown;
}

/**
 * Plans for many people on one day, with three queries in total. Returns a
 * map keyed by staff id. People not found get the default schedule.
 */
export const plansFor = async (
  people: PersonRef[],
  date: Date,
): Promise<Map<string, DayPlan>> => {
  const workDate = workDateOf(date);
  const settings = await getSettings();
  const deptIds = [
    ...new Set(
      people
        .map((p) => p.department)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const [departments, holiday] = await Promise.all([
    deptIds.length
      ? Department.find({ _id: { $in: deptIds } })
          .select('schedule')
          .lean()
      : Promise.resolve([]),
    Holiday.findOne({ date: workDate }).select('name').lean(),
  ]);
  const deptSchedule = new Map(
    departments.map((d) => [String(d._id), d.schedule ? String(d.schedule) : null]),
  );
  const scheduleIds = new Set<string>();
  for (const p of people) {
    const id = p.schedule
      ? String(p.schedule)
      : p.department
        ? deptSchedule.get(String(p.department))
        : null;
    if (id) scheduleIds.add(id);
  }
  const schedules = scheduleIds.size
    ? await WorkSchedule.find({ _id: { $in: [...scheduleIds] }, active: true }).lean()
    : [];
  const byId = new Map(
    schedules.map((s) => [String(s._id), s as unknown as ScheduleLike]),
  );
  const fallback = defaultSchedule(settings);
  const holidayName = holiday?.name ?? null;

  const plans = new Map<string, DayPlan>();
  for (const p of people) {
    const own = p.schedule ? byId.get(String(p.schedule)) : undefined;
    const dept = p.department
      ? byId.get(deptSchedule.get(String(p.department)) ?? '')
      : undefined;
    plans.set(String(p._id), build(workDate, own ?? dept ?? fallback, holidayName));
  }
  return plans;
};

/** One person's plan for a day (any instant on that Lagos day works). */
export const planFor = async (staffId: Id, date: Date = new Date()): Promise<DayPlan> => {
  const person = await Staff.findById(staffId).select('schedule department').lean();
  const plans = await plansFor([person ?? { _id: staffId }], date);
  return plans.get(String(staffId))!;
};

/** The default schedule's plan (admin-wide views like the Day Ribbon dot plot). */
export const defaultPlan = async (date: Date = new Date()): Promise<DayPlan> =>
  (await plansFor([{ _id: 'default' }], date)).get('default')!;

/**
 * One person's plan for every day from `start` to `end` (inclusive), with
 * four queries in total. Used to count leave working days [3.3].
 */
export const planRange = async (
  staffId: Id,
  start: Date,
  end: Date,
): Promise<Array<{ date: Date; plan: DayPlan }>> => {
  const first = workDateOf(start);
  const last = workDateOf(end);
  const [person, settings, holidays] = await Promise.all([
    Staff.findById(staffId).select('schedule department').lean(),
    getSettings(),
    Holiday.find({ date: { $gte: first, $lte: last } })
      .select('date name')
      .lean(),
  ]);
  let scheduleId: string | null = person?.schedule ? String(person.schedule) : null;
  if (!scheduleId && person?.department) {
    const dept = await Department.findById(person.department).select('schedule').lean();
    scheduleId = dept?.schedule ? String(dept.schedule) : null;
  }
  const own = scheduleId
    ? ((await WorkSchedule.findOne({
        _id: scheduleId,
        active: true,
      }).lean()) as unknown as ScheduleLike | null)
    : null;
  const schedule = own ?? defaultSchedule(settings);
  const holidayOn = new Map(holidays.map((h) => [h.date.toISOString(), h.name]));

  const days: Array<{ date: Date; plan: DayPlan }> = [];
  for (let d = first; d <= last; d = new Date(d.getTime() + 86_400_000)) {
    days.push({
      date: d,
      plan: build(d, schedule, holidayOn.get(d.toISOString()) ?? null),
    });
  }
  return days;
};
