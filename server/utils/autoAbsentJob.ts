import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import Leave from '../models/Leave.js';
import { handleSalaryDeduction } from './salaryDeduction.js';
import { DEDUCTION_REASONS } from '../config/attendancePolicy.js';
import { env } from '../config/env.js';
import { runOnce } from '../lib/jobs.js';
import { getSettings } from '../services/settingsService.js';
import { plansFor } from '../services/scheduleService.js';
import { autoClockOut } from '../services/attendanceService.js';
import { LAGOS_TZ, workDateBounds, workDateOf } from '../lib/time.js';

export const AUTO_ABSENT_JOB = 'auto-absent';

/**
 * Staff who could be expected at work. Excludes legacy 'admin' rows,
 * terminated and suspended staff. [BUG-20][3.1] Whether a given day is a
 * working day for them, and when, comes from their day plan [3.2].
 */
export const expectedStaffQuery = () => ({
  role: { $ne: 'admin' },
  status: { $ne: 'terminated' },
  employmentStage: { $ne: 'suspended' },
});

/**
 * Mark everyone without a clock-in as absent (or on leave) for the work date
 * containing `now`, and write the absence penalty. Only people whose day is
 * a working day and whose absence time has passed are touched; rest days and
 * holidays are left to the rest-day job. Idempotent: safe to re-run.
 * `only` limits the run to some staff ids (one schedule group).
 */
export const runAutoAbsent = async (now = new Date(), only?: Set<string>) => {
  const today = workDateOf(now);
  const summary = { absent: 0, leave: 0, skipped: 0, failed: 0 };

  const { attendance: policy } = await getSettings();
  const { start, end } = workDateBounds(today);

  const [people, records, leaves] = await Promise.all([
    Staff.find(expectedStaffQuery(), '_id name schedule department createdAt'),
    Attendance.find(
      { date: { $gte: start, $lte: end } },
      'staff status clockInTime salaryDeducted',
    ),
    // One query for everyone's approved leave covering today
    Leave.find(
      { status: 'approved', startDate: { $lte: end }, endDate: { $gte: start } },
      'staff',
    ),
  ]);
  const plans = await plansFor(people, today);

  const recordMap = new Map(records.map((r) => [r.staff.toString(), r]));
  const onLeave = new Set(leaves.map((l) => l.staff.toString()));

  for (const staff of people) {
    const staffId = staff._id.toString();
    if (only && !only.has(staffId)) continue;
    // Isolate failures per staff member so one bad record can't abort the run [BUG-03]
    try {
      const plan = plans.get(staffId)!;
      const record = recordMap.get(staffId);

      if (
        plan.kind !== 'work' ||
        now < plan.window.absentAt ||
        // Created after their clock-in closed: never had a chance [BUG-20]
        staff.createdAt >= plan.window.closes ||
        record?.clockInTime ||
        (record && ['leave', 'holiday', 'weekend'].includes(record.status))
      ) {
        summary.skipped += 1;
        continue;
      }

      if (onLeave.has(staffId)) {
        await Attendance.updateOne(
          { staff: staffId, date: today },
          {
            $set: { status: 'leave' },
            $setOnInsert: { staff: staffId, date: today },
          },
          { upsert: true },
        );
        summary.leave += 1;
        continue;
      }

      await Attendance.updateOne(
        { staff: staffId, date: today },
        {
          $set: { status: 'absent', salaryDeducted: true },
          $setOnInsert: { staff: staffId, date: today },
        },
        { upsert: true },
      );

      // handleSalaryDeduction is itself idempotent per staff/day/reason
      await handleSalaryDeduction(
        staffId,
        today,
        policy.penalties.absent,
        DEDUCTION_REASONS.absent,
      );

      summary.absent += 1;
    } catch (staffErr) {
      summary.failed += 1;
      console.error(
        `❌ Auto-absent failed for staff ${staff._id} (${staff.name}):`,
        staffErr,
      );
    }
  }

  return summary;
};

type TickOutcome =
  | { ran: true; result: Awaited<ReturnType<typeof runAutoAbsent>> }
  | {
      ran: false;
      reason: 'no-work-today' | 'too-early' | 'already-done' | 'in-progress';
    };

/**
 * Close yesterday's missed clock-outs, then run the absence check for each
 * group of people whose absence time has passed, at most once per day per
 * group. Called every 10 minutes and on boot, so a run missed while the
 * free-tier instance slept is caught up as soon as it wakes. [D3][3.2]
 */
export const autoAbsentTick = async (now = new Date()): Promise<TickOutcome> => {
  await autoClockOut(now);

  const today = workDateOf(now);
  const people = await Staff.find(expectedStaffQuery(), '_id schedule department');
  const plans = await plansFor(people, today);
  const { attendance } = await getSettings();

  // Group working people by when their absence is decided
  const groups = new Map<string, { at: Date; ids: Set<string> }>();
  for (const [id, plan] of plans) {
    if (plan.kind !== 'work') continue;
    const key = plan.times.absentJobAt;
    const group = groups.get(key) ?? { at: plan.window.absentAt, ids: new Set<string>() };
    group.ids.add(id);
    groups.set(key, group);
  }
  if (groups.size === 0) return { ran: false, reason: 'no-work-today' };

  const date = today.toISOString().slice(0, 10);
  const total = { absent: 0, leave: 0, skipped: 0, failed: 0 };
  let ranAny = false;
  let lastReason: 'too-early' | 'already-done' | 'in-progress' = 'too-early';
  for (const [time, group] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (now < group.at) continue;
    // The default time keeps the plain date key (as before schedules existed)
    const key = time === attendance.absentJobAt ? date : `${date}@${time}`;
    const outcome = await runOnce(AUTO_ABSENT_JOB, key, () =>
      runAutoAbsent(now, group.ids),
    );
    if ('result' in outcome) {
      ranAny = true;
      for (const k of Object.keys(total) as Array<keyof typeof total>) {
        total[k] += outcome.result[k];
      }
    } else {
      lastReason = outcome.reason;
    }
  }
  return ranAny ? { ran: true, result: total } : { ran: false, reason: lastReason };
};

const tick = async () => {
  try {
    const outcome = await autoAbsentTick();
    if (outcome.ran && !env.isTest) {
      console.log('✅ Auto-absent job completed.', outcome.result);
    }
  } catch (err) {
    console.error('❌ Auto-absent job error:', err);
  }
};

export default function startAutoAbsentJob() {
  // Every 10 minutes, every day, Lagos time (schedules can include weekends);
  // the tick decides whether it's time and makes sure each day runs once.
  // [BUG-10][D3][3.2]
  cron.schedule('*/10 * * * *', tick, { timezone: LAGOS_TZ });
  // Catch up immediately on boot (e.g. after the instance slept past 10:00)
  void tick();
}
