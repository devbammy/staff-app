import Staff from '../models/Staff.js';
import SalaryHistory from '../models/SalaryHistory.js';
import type { Id } from '../types/common.js';
import { recordAuditSafe, SYSTEM_ACTOR } from '../services/auditService.js';
import { planFor } from '../services/scheduleService.js';
import { type DateInput, monthStartOf, workDateBounds, workDateOf } from '../lib/time.js';

/**
 * Record a penalty in SalaryHistory. Idempotent per staff + work date + reason.
 *
 * SalaryHistory is the single source of truth for deductions; payroll sums it
 * per month. The old Staff.deductions running counter is no longer updated
 * [BUG-05].
 *
 * @param {string} staffId
 * @param {Date} date a work date (or any instant on that Lagos day)
 * @param {number} amount naira
 * @param {string} reason use DEDUCTION_REASONS from config/attendancePolicy.js
 * @returns {Promise<object|null>} the created record, or null if skipped
 */
export const handleSalaryDeduction = async (
  staffId: Id,
  date: DateInput,
  amount: number,
  reason: string,
) => {
  try {
    const day = workDateOf(date);

    // 🚫 Only on the person's working days: never on a rest day in their
    // schedule or a public holiday [3.2]
    if ((await planFor(staffId, day)).kind !== 'work') return null;

    // 🛑 Prevent duplicate deduction for same day + reason
    const { start, end } = workDateBounds(day);
    const exists = await SalaryHistory.exists({
      staff: staffId,
      reason,
      date: { $gte: start, $lte: end },
    });
    if (exists) return null;

    if (!(await Staff.exists({ _id: staffId }))) return null;

    const record = await SalaryHistory.create({
      staff: staffId,
      date: day,
      amount,
      reason,
      month: monthStartOf(day),
      description: `Deduction for ${reason}`,
    });
    // Money moved: record it (system action, from attendance policy)
    await recordAuditSafe(
      null,
      {
        action: 'deduction.create',
        entity: { type: 'SalaryHistory', id: record._id, label: reason },
        after: { staff: String(staffId), date: day, amount, reason },
      },
      { actor: SYSTEM_ACTOR },
    );
    return record;
  } catch (error) {
    console.error('❌ Salary deduction error:', error);
    return null;
  }
};
