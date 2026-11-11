import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import { recordAudit } from './auditService.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { parseMonthKey } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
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

/**
 * Create the payroll record for one staff member and month ('YYYY-MM').
 * Reading the deductions and writing the payroll happen in one transaction
 * where supported, so a penalty recorded mid-generation can't be half-counted.
 * [BUG-04][BUG-05][D2]
 */
export const generatePayrollForMonth = async (
  staffId: Id,
  month: string,
  req: Request | null = null,
) => {
  if (!parseMonthKey(month)) {
    throw new AppError('month must be in YYYY-MM format');
  }

  return withTransaction(async (session) => {
    const staff = await Staff.findById(staffId).session(session);
    if (!staff) throw new AppError('Staff not found', 404);

    if (await Payroll.exists({ staff: staffId, month }).session(session)) {
      throw new AppError('Payroll already exists for this month');
    }

    const deductions = (await getMonthDeductions(staff._id, month, session))!;
    const baseSalary = staff.salary || 0;
    const netSalary = Math.max(0, baseSalary - deductions.total);

    const [payroll] = await Payroll.create(
      [
        {
          staff: staff._id,
          month,
          baseSalary,
          totalDeductions: deductions.total,
          deductionBreakdown: deductions.items.map(({ date, reason, amount }) => ({
            date,
            reason,
            amount,
          })),
          netSalary,
          status: 'pending',
        },
      ],
      { session },
    );

    // Audited inside the transaction: no payroll without its audit record
    await recordAudit(
      req,
      {
        action: 'payroll.generate',
        entity: { type: 'Payroll', id: payroll._id, label: `${staff.name} ${month}` },
        after: {
          staff: staff._id,
          month,
          baseSalary,
          totalDeductions: deductions.total,
          netSalary,
        },
      },
      { session },
    );

    return { payroll, staffName: staff.name, netSalary };
  });
};
