import SalaryHistory from '../models/SalaryHistory.js';
import { parseMonthKey } from '../lib/time.js';
import type { Id } from '../types/common.js';

/**
 * Deductions for one staff member in one month, read from SalaryHistory,
 * the single source of truth. [BUG-05]
 * @param {string} staffId
 * @param {string} monthKey 'YYYY-MM'
 * @returns {Promise<{ total: number, items: object[] } | null>} null if month invalid
 */
export interface MonthDeductions {
  total: number;
  items: Array<{
    date: Date;
    amount: number;
    reason: string;
    description?: string | null;
  }>;
}

export const getMonthDeductions = async (
  staffId: Id,
  monthKey: string,
): Promise<MonthDeductions | null> => {
  const bounds = parseMonthKey(monthKey);
  if (!bounds) return null;

  const items = await SalaryHistory.find({
    staff: staffId,
    date: { $gte: bounds.start, $lte: bounds.end },
  })
    .sort({ date: 1 })
    .select('date amount reason description')
    .lean();

  const total = items.reduce((sum, i) => sum + (i.amount || 0), 0);
  return { total, items };
};
