import type { RequestHandler } from 'express';
import type { PopulatedPerson } from '../types/common.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { monthKeyOf, parseMonthKey, workDateOf } from '../lib/time.js';
import { getMonthDeductions } from '../services/payrollService.js';

const PAYMENT_METHODS = ['Bank Transfer', 'Cash', 'Check'];

// ✅ Generate payroll record for a staff for a given month ('YYYY-MM').
// Deductions are summed from that month's SalaryHistory only [BUG-04][BUG-05].
export const generatePayroll: RequestHandler = async (req, res) => {
  try {
    const { staffId, month } = req.body;

    if (!parseMonthKey(month)) {
      return res.status(400).json({
        success: false,
        message: 'month must be in YYYY-MM format',
      });
    }

    const staff = await Staff.findById(staffId);
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found' });
    }

    // Check if payroll already exists for this month
    const existing = await Payroll.exists({ staff: staffId, month });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Payroll already exists for this month',
      });
    }

    const deductions = await getMonthDeductions(staff._id, month);
    if (!deductions) {
      return res
        .status(400)
        .json({ success: false, message: 'month must be in YYYY-MM format' });
    }
    const { total: totalDeductions, items } = deductions;
    const baseSalary = staff.salary || 0;
    const netSalary = Math.max(0, baseSalary - totalDeductions);

    const payroll = await Payroll.create({
      staff: staff._id,
      month,
      baseSalary,
      totalDeductions,
      deductionBreakdown: items.map(({ date, reason, amount }) => ({
        date,
        reason,
        amount,
      })),
      netSalary,
      status: 'pending',
    });

    return res.status(201).json({
      success: true,
      message: `Payroll generated for ${staff.name}. Net: ₦${netSalary}`,
      payroll,
    });
  } catch (error) {
    // Unique index race: two generate requests at once
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Payroll already exists for this month',
      });
    }
    console.error('❌ Generate payroll error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Staff: this month's (or ?month=YYYY-MM) deductions so far
export const getMyDeductions: RequestHandler = async (req, res) => {
  try {
    const month = String(req.query.month || monthKeyOf(workDateOf(new Date())));
    const result = await getMonthDeductions(req.staff!.id, month);
    if (!result) {
      return res.status(400).json({
        success: false,
        message: 'month must be in YYYY-MM format',
      });
    }
    return res.status(200).json({ success: true, month, ...result });
  } catch (error) {
    console.error('❌ Get my deductions error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Mark salary as paid
export const markSalaryPaid: RequestHandler = async (req, res) => {
  try {
    const { payrollId } = req.params;
    const { paymentMethod } = req.body ?? {};

    if (paymentMethod && !PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}`,
      });
    }

    const payroll = await Payroll.findById(payrollId).populate<{
      staff: PopulatedPerson | null;
    }>('staff', 'name email');
    if (!payroll) {
      return res
        .status(404)
        .json({ success: false, message: 'Payroll not found' });
    }

    if (payroll.status === 'paid') {
      return res
        .status(400)
        .json({ success: false, message: 'Payroll is already marked paid' });
    }

    payroll.status = 'paid';
    payroll.paidAt = new Date();
    if (paymentMethod) payroll.paymentMethod = paymentMethod;
    await payroll.save();

    return res.status(200).json({
      success: true,
      message: `Salary marked as paid for ${payroll.staff?.name ?? "staff member"}`,
      payroll,
    });
  } catch (error) {
    console.error('❌ Mark salary paid error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Get the logged-in staff member's payroll history.
// Staff may only ever read their own records [SEC-04]. GET /payroll/me ignores
// params; the legacy GET /payroll/:staffId is allowed only for the caller's own id.
export const getStaffPayroll: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;

    if (req.params.staffId && req.params.staffId !== String(staffId)) {
      return res.status(403).json({
        success: false,
        message: 'You can only view your own payroll',
      });
    }

    const payrolls = await Payroll.find({ staff: staffId })
      .populate({
        path: 'staff',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ month: -1 });

    return res.status(200).json({
      success: true,
      count: payrolls.length,
      payrolls,
    });
  } catch (error) {
    console.error('❌ Get staff payroll error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Get all payrolls (admin overview)
export const getAllPayrolls: RequestHandler = async (req, res) => {
  try {
    const payrolls = await Payroll.find()
      .populate({
        path: 'staff',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ month: -1 });

    return res.status(200).json({
      success: true,
      count: payrolls.length,
      payrolls,
    });
  } catch (error) {
    console.error('❌ Get all payrolls error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const getAllSalaryHistory: RequestHandler = async (req, res) => {
  try {
    const { month } = req.query; // optional month filter

    const query: Record<string, unknown> = {};
    if (month) {
      // 'YYYY-MM' (or a date string; only year-month is used) [BUG-10]
      const bounds = parseMonthKey(String(month).slice(0, 7));
      if (!bounds) {
        return res
          .status(400)
          .json({ success: false, message: 'month must be YYYY-MM' });
      }
      query.date = { $gte: bounds.start, $lte: bounds.end };
    }

    const records = await SalaryHistory.find(query)
      .sort({ date: -1 })
      .populate('staff', 'name email')
      .lean();

    res.json({ success: true, records });
  } catch (err) {
    console.error('❌ Salary history error:', err.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
