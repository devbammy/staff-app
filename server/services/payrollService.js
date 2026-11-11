import SalaryHistory from '../models/SalaryHistory.js';
import { parseMonthKey } from '../lib/time.js';

/**
 * Deductions for one staff member in one month, read from SalaryHistory,
 * the single source of truth. [BUG-05]
 * @param {string} staffId
 * @param {string} monthKey 'YYYY-MM'
 * @returns {Promise<{ total: number, items: object[] } | null>} null if month invalid
 */
export const getMonthDeductions = async (staffId, monthKey) => {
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
