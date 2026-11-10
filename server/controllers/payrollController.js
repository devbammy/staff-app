import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';

// ✅ Generate payroll record for a staff for a given month
export const generatePayroll = async (req, res) => {
  try {
    const { staffId, month } = req.body;

    const staff = await Staff.findById(staffId);
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found' });
    }

    // Check if payroll already exists for this month
    const existing = await Payroll.findOne({ staff: staffId, month });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Payroll already exists for this month',
      });
    }

    // 1. Calculate the Net Salary
    const baseSalary = staff.salary;
    const totalDeductions = staff.deductions || 0;
    const netSalary = Math.max(0, baseSalary - totalDeductions);

    // 2. Create the record (Ensure your model has these fields)
    const payroll = await Payroll.create({
      staff: staff._id,
      month,
      baseSalary: baseSalary,
      deductions: totalDeductions,
      netSalary: netSalary, // This is the actual amount to be paid
      status: 'pending',
    });

    // 3. 🧹 RESET staff deductions for the new month
    staff.deductions = 0;
    await staff.save();

    return res.status(201).json({
      success: true,
      message: `Payroll generated for ${staff.name}. Net: ₦${netSalary}`,
      payroll,
    });
  } catch (error) {
    console.error('❌ Generate payroll error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Mark salary as paid
export const markSalaryPaid = async (req, res) => {
  try {
    const { payrollId } = req.params;

    const payroll = await Payroll.findById(payrollId).populate(
      'staff',
      'name email',
    );
    if (!payroll) {
      return res
        .status(404)
        .json({ success: false, message: 'Payroll not found' });
    }

    payroll.status = 'paid';
    payroll.paidAt = new Date();
    await payroll.save();

    return res.status(200).json({
      success: true,
      message: `Salary marked as paid for ${payroll.staff.name}`,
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
export const getStaffPayroll = async (req, res) => {
  try {
    const staffId = req.staff.id;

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
export const getAllPayrolls = async (req, res) => {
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

export const getAllSalaryHistory = async (req, res) => {
  try {
    const { month } = req.query; // optional month filter

    const query = {};
    if (month) {
      const startOfMonth = new Date(month);
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
      const endOfMonth = new Date(month);
      endOfMonth.setMonth(endOfMonth.getMonth() + 1);
      endOfMonth.setDate(0);
      endOfMonth.setHours(23, 59, 59, 999);

      query.date = { $gte: startOfMonth, $lte: endOfMonth };
    }

    const records = await SalaryHistory.find(query)
      .sort({ date: -1 })
      .populate('staff', 'name email')
      .lean();

    res.json({ success: true, records });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
