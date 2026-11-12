import type { ClientSession } from 'mongoose';
import Attendance from '../models/Attendance.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import type { Id } from '../types/common.js';
import { DEDUCTION_REASONS } from '../config/attendancePolicy.js';
import { addDays, monthKeyOf, workDateBounds, workDateOf } from '../lib/time.js';

/**
 * When a leave is approved after some of its days already passed, those days
 * may have been marked absent with a penalty by the 10:00 job. Convert them to
 * 'leave' and reverse the absence penalty. [BUG-12]
 *
 * Months whose payroll was already generated are left untouched (that payroll
 * is a snapshot) and reported in `lockedMonths` so HR can adjust manually.
 * Late-arrival penalties are not touched: the person did come in.
 *
 * Idempotent: running it twice changes nothing the second time.
 */
export interface ReconciliationSummary {
  daysConvertedToLeave: number;
  deductionsReversed: number;
  amountReversed: number;
  lockedMonths: string[];
}

/** The leave fields reconciliation needs. */
export interface LeaveLike {
  staff: Id;
  startDate: Date;
  endDate: Date;
}

export const reconcileApprovedLeave = async (
  leave: LeaveLike,
  now: Date = new Date(),
  session: ClientSession | null = null,
): Promise<ReconciliationSummary> => {
  const summary: ReconciliationSummary = {
    daysConvertedToLeave: 0,
    deductionsReversed: 0,
    amountReversed: 0,
    lockedMonths: [],
  };

  const today = workDateOf(now);
  const first = workDateOf(leave.startDate);
  const last = workDateOf(leave.endDate);
  const lockedCache = new Map<string, boolean>();

  const isLocked = async (monthKey: string): Promise<boolean> => {
    if (!lockedCache.has(monthKey)) {
      lockedCache.set(
        monthKey,
        Boolean(
          // Final payroll only: a draft run is recalculated [3.4]
          await Payroll.exists({
            staff: leave.staff,
            month: monthKey,
            $or: [{ run: { $exists: false } }, { run: null }, { locked: true }],
          }).session(session),
        ),
      );
    }
    return lockedCache.get(monthKey) ?? false;
  };

  for (let day = first; day <= last && day <= today; day = addDays(day, 1)) {
    // No weekday skip: only 'absent' rows change, so rest days and holidays
    // (which are never absent) are unaffected, and weekend shifts work [3.2]

    const monthKey = monthKeyOf(day);
    if (await isLocked(monthKey)) {
      if (!summary.lockedMonths.includes(monthKey)) summary.lockedMonths.push(monthKey);
      continue;
    }

    const converted = await Attendance.updateOne(
      {
        staff: leave.staff,
        date: day,
        status: 'absent',
        clockInTime: { $exists: false },
      },
      { $set: { status: 'leave', salaryDeducted: false } },
      { session: session ?? undefined },
    );
    summary.daysConvertedToLeave += converted.modifiedCount;

    const { start, end } = workDateBounds(day);
    const penalties = await SalaryHistory.find({
      staff: leave.staff,
      reason: DEDUCTION_REASONS.absent,
      date: { $gte: start, $lte: end },
    }).session(session);
    for (const p of penalties) {
      summary.deductionsReversed += 1;
      summary.amountReversed += p.amount || 0;
      await p.deleteOne({ session });
    }
  }

  return summary;
};
