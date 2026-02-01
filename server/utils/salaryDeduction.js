import Staff from '../models/Staff.js';
import SalaryHistory from '../models/SalaryHistory.js';

export const handleSalaryDeduction = async (staffId, date, amount, reason) => {
  try {
    const now = new Date(date);

    // Normalize day (Lagos)
    const startOfDay = new Date(date);
    startOfDay.setUTCHours(0, 0, 0, 0); // Always 00:00 UTC

    const endOfDay = new Date(date);
    endOfDay.setUTCHours(23, 59, 59, 999);

    // 🚫 Skip weekends
    const day = startOfDay.getUTCDay();
    if (day === 0 || day === 6) return;

    // 📅 Month boundaries (for reset)
    const startOfMonth = new Date(
      Date.UTC(
        startOfDay.getUTCFullYear(),
        startOfDay.getUTCMonth(),
        1,
        0,
        0,
        0,
        0
      )
    );

    // 🛑 Prevent duplicate deduction for same day + reason
    const exists = await SalaryHistory.findOne({
      staff: staffId,
      reason,
      date: { $gte: startOfDay, $lte: endOfDay },
    });

    if (exists) return;

    const staff = await Staff.findById(staffId);
    if (!staff) return;

    // 💸 Log deduction (do NOT mutate base salary)
    await SalaryHistory.create({
      staff: staffId,
      date: startOfDay, // Stored as UTC Midnight
      amount,
      reason,
      month: startOfMonth,
      description: `Deduction for ${reason}`,
    });
    // Optional: update cached monthly total on Staff
    await Staff.findByIdAndUpdate(staffId, {
      $inc: { deductions: amount },
    });
  } catch (error) {
    console.error('❌ Salary deduction error:', error);
  }
};
