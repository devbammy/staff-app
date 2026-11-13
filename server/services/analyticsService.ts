import mongoose from 'mongoose';
import Attendance from '../models/Attendance.js';
import Department from '../models/Department.js';
import EmploymentEvent from '../models/EmploymentEvent.js';
import Leave from '../models/Leave.js';
import LeaveLedger from '../models/LeaveLedger.js';
import PayrollRun from '../models/PayrollRun.js';
import Staff from '../models/Staff.js';
import Task from '../models/Task.js';
import { addDays, monthKeyOf, parseMonthKey, workDateOf } from '../lib/time.js';
import type { Id } from '../types/common.js';

/**
 * Reports and analytics [3.9]. Everything is worked out from the records
 * the app already keeps; nothing here writes. Months are Lagos calendar
 * months ('YYYY-MM'), work dates are UTC midnight of the Lagos day.
 */

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const oid = (i: Id) => new mongoose.Types.ObjectId(String(i));

/** The last `n` month keys, oldest first, ending with the month of `now`. */
export const lastMonths = (n: number, now = new Date()) => {
  const today = workDateOf(now);
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    keys.push(
      monthKeyOf(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1))),
    );
  }
  return keys;
};

// ---------- employment intervals ----------

interface Person {
  _id: unknown;
  name: string;
  department?: unknown;
  employmentType?: string | null;
  employmentStage?: string | null;
  gender?: string | null;
  startDate?: Date | null;
  probationEndDate?: Date | null;
  createdAt?: Date;
  status?: string;
}

/**
 * For each person: dates they joined (start date, then any rejoin) and left
 * (exit events, or the last update for old deactivated rows with no event).
 */
const intervals = async (people: Person[]) => {
  const events = await EmploymentEvent.find({
    staff: { $in: people.map((p) => p._id) },
    type: { $in: ['exited', 'rejoined'] },
  })
    .select('staff type effectiveDate exitReason')
    .sort({ effectiveDate: 1 })
    .lean();
  const byStaff = new Map<string, typeof events>();
  for (const e of events)
    byStaff.set(String(e.staff), [...(byStaff.get(String(e.staff)) ?? []), e]);
  return new Map(
    people.map((p) => {
      const start = workDateOf(p.startDate ?? p.createdAt ?? new Date(0));
      const list = byStaff.get(String(p._id)) ?? [];
      return [
        String(p._id),
        { start, events: list, terminated: p.status === 'terminated' },
      ];
    }),
  );
};

type Intervals = Awaited<ReturnType<typeof intervals>>;

/** Was this person employed at the end of `day`? */
const activeOn = (iv: Intervals extends Map<string, infer V> ? V : never, day: Date) => {
  if (iv.start > day) return false;
  let active = true;
  for (const e of iv.events) {
    if (e.effectiveDate > day) break;
    active = e.type === 'rejoined';
  }
  // Deactivated before exit events existed: count as gone (no date known)
  if (iv.terminated && !iv.events.length) return false;
  return active;
};

const peopleQuery = (staffIds?: Id[]) => ({
  role: { $ne: 'admin' },
  ...(staffIds ? { _id: { $in: staffIds } } : {}),
});

// ---------- headcount and turnover ----------

export const headcountSeries = async (months: string[], staffIds?: Id[]) => {
  const people = (await Staff.find(peopleQuery(staffIds))
    .select('name startDate createdAt status')
    .lean()) as Person[];
  const iv = await intervals(people);
  return months.map((m) => {
    const { start, end } = parseMonthKey(m)!;
    // The month's last work date. Not workDateOf(end): 23:59 UTC is already
    // the next day in Lagos.
    const endDay = addDays(new Date(end.getTime() + 1), -1);
    const before = addDays(start, -1);
    let headcount = 0;
    let opening = 0;
    let hires = 0;
    let exits = 0;
    let voluntary = 0;
    for (const v of iv.values()) {
      if (activeOn(v, endDay)) headcount += 1;
      if (activeOn(v, before)) opening += 1;
      if (v.start >= start && v.start <= endDay) hires += 1;
      for (const e of v.events) {
        if (
          e.type === 'exited' &&
          e.effectiveDate >= start &&
          e.effectiveDate <= endDay
        ) {
          exits += 1;
          if (e.exitReason === 'resignation' || e.exitReason === 'retirement')
            voluntary += 1;
        }
      }
    }
    const average = (opening + headcount) / 2;
    return {
      month: m,
      headcount,
      hires,
      exits,
      voluntaryExits: voluntary,
      turnover: pct(exits, average),
    };
  });
};

// ---------- attendance ----------

export const attendanceSeries = async (months: string[], staffIds?: Id[]) => {
  const first = parseMonthKey(months[0])!.start;
  const last = parseMonthKey(months[months.length - 1])!.end;
  const rows = await Attendance.aggregate<{ _id: { m: string; s: string }; n: number }>([
    {
      $match: {
        date: { $gte: first, $lte: last },
        ...(staffIds ? { staff: { $in: staffIds.map(oid) } } : {}),
      },
    },
    {
      $group: {
        _id: {
          m: { $dateToString: { date: '$date', format: '%Y-%m', timezone: 'UTC' } },
          s: '$status',
        },
        n: { $sum: 1 },
      },
    },
  ]);
  return months.map((m) => {
    const c = (s: string) => rows.find((r) => r._id.m === m && r._id.s === s)?.n ?? 0;
    const present = c('present');
    const late = c('late');
    const absent = c('absent');
    const leave = c('leave');
    return {
      month: m,
      present,
      late,
      absent,
      leave,
      // Of working days not on leave, how many were attended
      attendanceRate: pct(present + late, present + late + absent),
      punctuality: pct(present, present + late),
    };
  });
};

// ---------- leave ----------

/** Days credited and used per leave type in a year. */
export const leaveUtilisation = async (year: number, staffIds?: Id[]) => {
  const rows = await LeaveLedger.aggregate<{
    _id: { t: string; k: string };
    days: number;
  }>([
    {
      $match: {
        year,
        ...(staffIds ? { staff: { $in: staffIds.map(oid) } } : {}),
      },
    },
    { $group: { _id: { t: '$leaveType', k: '$kind' }, days: { $sum: '$days' } } },
  ]);
  const types = [...new Set(rows.map((r) => r._id.t))].sort();
  return types.map((t) => {
    const sum = (kinds: string[]) =>
      rows
        .filter((r) => r._id.t === t && kinds.includes(r._id.k))
        .reduce((s, r) => s + r.days, 0);
    const credited = Math.round(sum(['accrual', 'adjustment', 'carry_in']) * 10) / 10;
    const used = Math.round(-sum(['usage', 'reversal']) * 10) / 10;
    return { leaveType: t, credited, used, utilisation: pct(used, credited) };
  });
};

// ---------- payroll cost ----------

export const payrollSeries = async (months: string[]) => {
  const runs = await PayrollRun.find({ month: { $in: months } })
    .select('month status totals')
    .lean();
  return months.map((m) => {
    const r = runs.find((x) => x.month === m);
    return {
      month: m,
      status: r?.status ?? null,
      // Draft figures can still change
      final: r ? ['approved', 'locked'].includes(r.status) : false,
      headcount: r?.totals?.headcount ?? 0,
      gross: r?.totals?.gross ?? 0,
      net: r?.totals?.net ?? 0,
      employerCost: r?.totals?.employerCost ?? 0,
      paye: r?.totals?.paye ?? 0,
    };
  });
};

// ---------- snapshot ----------

const countBy = <T>(list: T[], key: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of list) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return [...m]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
};

export const snapshot = async (staffIds?: Id[], now = new Date()) => {
  const today = workDateOf(now);
  const people = await Staff.find({
    ...peopleQuery(staffIds),
    status: { $ne: 'terminated' },
  })
    .select(
      'name department employmentType employmentStage gender startDate createdAt probationEndDate',
    )
    .populate('department', 'name')
    .lean();
  const tenureYears = people.map(
    (p) =>
      (today.getTime() - workDateOf(p.startDate ?? p.createdAt ?? today).getTime()) /
      (365.25 * 86400000),
  );
  const in30 = addDays(today, 30);
  return {
    headcount: people.length,
    byDepartment: countBy(
      people,
      (p) => (p.department as { name?: string } | null)?.name ?? 'No department',
    ),
    byType: countBy(people, (p) => p.employmentType ?? 'not_set'),
    byGender: countBy(people, (p) => p.gender || 'not_set'),
    onProbation: people.filter((p) => p.employmentStage === 'probation').length,
    probationEndingSoon: people
      .filter(
        (p) =>
          p.probationEndDate && p.probationEndDate >= today && p.probationEndDate <= in30,
      )
      .map((p) => ({ _id: p._id, name: p.name, date: p.probationEndDate })),
    averageTenureYears: tenureYears.length
      ? Math.round((tenureYears.reduce((a, b) => a + b, 0) / tenureYears.length) * 10) /
        10
      : 0,
  };
};

// ---------- whole company ----------

export const hrDashboard = async (opts: {
  months: number;
  includePayroll: boolean;
  now?: Date;
}) => {
  const months = lastMonths(opts.months, opts.now);
  const year = Number(months[months.length - 1].slice(0, 4));
  const [snap, people, attendance, leave, payroll] = await Promise.all([
    snapshot(undefined, opts.now),
    headcountSeries(months),
    attendanceSeries(months),
    leaveUtilisation(year),
    opts.includePayroll ? payrollSeries(months) : Promise.resolve(null),
  ]);
  // Rolling turnover over the period: exits / average headcount
  const exits = people.reduce((s, m) => s + m.exits, 0);
  const avg = people.reduce((s, m) => s + m.headcount, 0) / people.length;
  return {
    months,
    year,
    snapshot: snap,
    people,
    turnover: {
      exits,
      averageHeadcount: Math.round(avg * 10) / 10,
      rate: pct(exits, avg),
    },
    attendance,
    leave,
    payroll,
  };
};

// ---------- one department ----------

/** Departments this viewer may see: all for reports:read, else the ones they lead. */
export const visibleDepartments = async (staffId: Id, all: boolean) =>
  Department.find(all ? {} : { teamLead: staffId })
    .select('name teamLead')
    .sort({ name: 1 })
    .lean();

export const departmentDashboard = async (
  departmentId: Id,
  opts: { months: number; now?: Date },
) => {
  const dept = await Department.findById(departmentId)
    .select('name teamLead')
    .populate('teamLead', 'name')
    .lean();
  if (!dept) return null;
  const today = workDateOf(opts.now ?? new Date());
  const monthKey = monthKeyOf(today);
  const { start: monthStart } = parseMonthKey(monthKey)!;
  const members = await Staff.find({
    department: departmentId,
    status: { $ne: 'terminated' },
    role: { $ne: 'admin' },
  })
    .select('name jobTitle')
    .sort({ name: 1 })
    .lean();
  const ids = members.map((m) => m._id);
  const months = lastMonths(opts.months, opts.now);
  const year = today.getUTCFullYear();
  const [snap, attendance, leave, todayRows, monthRows, onLeave, tasks, ledger] =
    await Promise.all([
      snapshot(ids, opts.now),
      attendanceSeries(months, ids),
      leaveUtilisation(year, ids),
      Attendance.find({ staff: { $in: ids }, date: today })
        .select('staff status')
        .lean(),
      Attendance.find({ staff: { $in: ids }, date: { $gte: monthStart, $lte: today } })
        .select('staff status')
        .lean(),
      Leave.find({
        staff: { $in: ids },
        status: 'approved',
        startDate: { $lte: addDays(today, 7) },
        endDate: { $gte: today },
      })
        .select('staff leaveType startDate endDate')
        .populate('staff', 'name')
        .lean(),
      Task.find({
        assignedTo: { $in: ids },
        $or: [{ status: { $ne: 'completed' } }, { updatedAt: { $gte: monthStart } }],
      })
        .select('assignedTo status dueDate updatedAt')
        .lean(),
      LeaveLedger.aggregate<{ _id: unknown; days: number }>([
        { $match: { staff: { $in: ids }, year, kind: { $in: ['usage', 'reversal'] } } },
        { $group: { _id: '$staff', days: { $sum: '$days' } } },
      ]),
    ]);
  const count = (rows: Array<{ status: string }>, s: string) =>
    rows.filter((r) => r.status === s).length;
  const people = members.map((m) => {
    const mine = monthRows.filter((r) => String(r.staff) === String(m._id));
    const t = tasks.filter((x) => String(x.assignedTo) === String(m._id));
    return {
      _id: m._id,
      name: m.name,
      jobTitle: m.jobTitle ?? null,
      today: todayRows.find((r) => String(r.staff) === String(m._id))?.status ?? null,
      late: count(mine, 'late'),
      absent: count(mine, 'absent'),
      attendanceRate: pct(
        count(mine, 'present') + count(mine, 'late'),
        count(mine, 'present') + count(mine, 'late') + count(mine, 'absent'),
      ),
      leaveDaysThisYear:
        Math.round(
          -(ledger.find((l) => String(l._id) === String(m._id))?.days ?? 0) * 10,
        ) / 10,
      openTasks: t.filter((x) => x.status !== 'completed').length,
      overdueTasks: t.filter(
        (x) => x.status !== 'completed' && x.dueDate && x.dueDate < today,
      ).length,
    };
  });
  return {
    department: { _id: dept._id, name: dept.name, teamLead: dept.teamLead },
    months,
    year,
    snapshot: snap,
    today: {
      present: count(todayRows, 'present'),
      late: count(todayRows, 'late'),
      absent: count(todayRows, 'absent'),
      leave: count(todayRows, 'leave'),
      notIn: members.length - todayRows.length,
    },
    attendance,
    leave,
    onLeave: onLeave.map((l) => ({
      name: (l.staff as { name?: string })?.name,
      leaveType: l.leaveType,
      startDate: l.startDate,
      endDate: l.endDate,
    })),
    tasks: {
      open: tasks.filter((x) => x.status !== 'completed').length,
      overdue: tasks.filter(
        (x) => x.status !== 'completed' && x.dueDate && x.dueDate < today,
      ).length,
      completedThisMonth: tasks.filter(
        (x) => x.status === 'completed' && x.updatedAt >= monthStart,
      ).length,
    },
    people,
  };
};
