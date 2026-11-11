import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import Leave from '../models/Leave.js';
import { handleSalaryDeduction } from './salaryDeduction.js';
import {
  ATTENDANCE_POLICY,
  DEDUCTION_REASONS,
} from '../config/attendancePolicy.js';
import {
  LAGOS_TZ,
  isWeekendWorkDate,
  lagosTimeOn,
  workDateBounds,
  workDateOf,
} from '../lib/time.js';

/**
 * Staff expected to clock in on a given work date. [BUG-20]
 * Excludes legacy 'admin' rows, terminated staff, and anyone created after
 * that day's clock-in window closed (they never had a chance to clock in).
 */
export const expectedStaffQuery = (workDate: Date) => {
  const { hours, minutes } = ATTENDANCE_POLICY.clockInCloses;
  return {
    role: { $ne: 'admin' },
    status: { $ne: 'terminated' },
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

  const { start, end } = workDateBounds(today);

  const [allStaff, records, leaves] = await Promise.all([
    Staff.find(expectedStaffQuery(today), '_id name'),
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
        ATTENDANCE_POLICY.penalties.absent,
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

export default function startAutoAbsentJob() {
  const { hours, minutes } = ATTENDANCE_POLICY.absentJobAt;

  // Runs in Lagos time regardless of the server's timezone [BUG-10]
  cron.schedule(
    `${minutes} ${hours} * * 1-5`,
    async () => {
      try {
        const summary = await runAutoAbsent();
        console.log('✅ Auto-absent job completed.', summary);
      } catch (err) {
        console.error('❌ Auto-absent job error:', err);
      }
    },
    { timezone: LAGOS_TZ },
  );
}
