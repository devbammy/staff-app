import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import Leave from '../models/Leave.js';
import { handleSalaryDeduction } from './salaryDeduction.js';
import { DEDUCTION_REASONS } from '../config/attendancePolicy.js';
import { env } from '../config/env.js';
import { runOnce } from '../lib/jobs.js';
import { clockTime, getSettings } from '../services/settingsService.js';
import {
  LAGOS_TZ,
  isWeekendWorkDate,
  lagosTimeOn,
  workDateBounds,
  workDateOf,
} from '../lib/time.js';

export const AUTO_ABSENT_JOB = 'auto-absent';

/**
 * Staff expected to clock in on a given work date. [BUG-20]
 * Excludes legacy 'admin' rows, terminated staff, and anyone created after
 * that day's clock-in window closed (they never had a chance to clock in).
 */
export const expectedStaffQuery = (workDate: Date, clockInCloses: string) => {
  const { hours, minutes } = clockTime(clockInCloses);
  return {
    role: { $ne: 'admin' },
    status: { $ne: 'terminated' },
    // Suspended staff aren't expected at work: no absences or penalties
    employmentStage: { $ne: 'suspended' },
    createdAt: { $lt: lagosTimeOn(workDate, hours, minutes) },
  };
};

/**
 * Mark everyone without a clock-in as absent (or on leave) for the work date
 * containing `now`, and write the absence penalty. Idempotent: safe to re-run.
 * Returns a summary for logging and tests.
 */
export const runAutoAbsent = async (now = new Date()) => {
  const today = workDateOf(now);
  const summary = { absent: 0, leave: 0, skipped: 0, failed: 0 };

  if (isWeekendWorkDate(today)) return summary;

  const { attendance: policy } = await getSettings();
  const { start, end } = workDateBounds(today);

  const [allStaff, records, leaves] = await Promise.all([
    Staff.find(expectedStaffQuery(today, policy.clockInCloses), '_id name'),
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

  const recordMap = new Map(records.map((r) => [r.staff.toString(), r]));
  const onLeave = new Set(leaves.map((l) => l.staff.toString()));

  for (const staff of allStaff) {
    // Isolate failures per staff member so one bad record can't abort the run [BUG-03]
    try {
      const staffId = staff._id.toString();
      const record = recordMap.get(staffId);

      if (record?.clockInTime) {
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

/**
 * Run today's auto-absent once the configured time has passed, at most once
 * per day. Called every 10 minutes and on boot, so a run missed while the
 * free-tier instance slept is caught up as soon as it wakes. [D3]
 */
export const autoAbsentTick = async (now = new Date()) => {
  const today = workDateOf(now);
  if (isWeekendWorkDate(today))
    return { ran: false as const, reason: 'weekend' as const };

  const { attendance } = await getSettings();
  const { hours, minutes } = clockTime(attendance.absentJobAt);
  if (now < lagosTimeOn(today, hours, minutes)) {
    return { ran: false as const, reason: 'too-early' as const };
  }

  return runOnce(AUTO_ABSENT_JOB, today.toISOString().slice(0, 10), () =>
    runAutoAbsent(now),
  );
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
  // Every 10 minutes on weekdays, Lagos time; the tick decides whether it's
  // time and makes sure each day runs once. [BUG-10][D3]
  cron.schedule('*/10 * * * 1-5', tick, { timezone: LAGOS_TZ });
  // Catch up immediately on boot (e.g. after the instance slept past 10:00)
  void tick();
}
