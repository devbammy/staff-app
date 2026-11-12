import type { ClientSession } from 'mongoose';
import SalaryHistory from '../models/SalaryHistory.js';
import { parseMonthKey } from '../lib/time.js';
import type { Id } from '../types/common.js';

export interface MonthDeductions {
  total: number;
  items: Array<{
    date: Date;
    amount: number;
    reason: string;
    description?: string | null;
  }>;
}

/**
 * Deductions for one staff member in one month, read from SalaryHistory,
 * the single source of truth. [BUG-05] Returns null if the month is invalid.
 */
export const getMonthDeductions = async (
  staffId: Id,
  monthKey: string,
  session: ClientSession | null = null,
): Promise<MonthDeductions | null> => {
  const bounds = parseMonthKey(monthKey);
  if (!bounds) return null;

  const items = await SalaryHistory.find({
    staff: staffId,
    date: { $gte: bounds.start, $lte: bounds.end },
  })
    .sort({ date: 1 })
    .select('date amount reason description')
    .session(session)
    .lean();

  const total = items.reduce((sum, i) => sum + (i.amount || 0), 0);
  return { total, items };
};
