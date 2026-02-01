import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import Leave from '../models/Leave.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';

export default function startAutoAbsentJob() {
  // ⏰ 9:32 AM Lagos is 8:32 AM UTC.
  // Adjust the cron expression to '32 8 * * *' if your server is UTC.
  cron.schedule('32 8 * * *', async () => {
    try {
      const now = new Date();

      // 1️⃣ Normalize to UTC Midnight (The Standard)
      const startOfDay = new Date(now);
      startOfDay.setUTCHours(0, 0, 0, 0);

      const endOfDay = new Date(now);
      endOfDay.setUTCHours(23, 59, 59, 999);

      // 🚫 Use getUTCDay to stay consistent
      const day = now.getUTCDay();
      if (day === 0 || day === 6) return;

      const allStaff = await Staff.find({}, '_id name');

      // 2️⃣ Find who already has a record (Clocked-in, Late, or Weekend)
      const existing = await Attendance.find(
        {
          date: { $gte: startOfDay, $lte: endOfDay },
        },
        'staff status'
      );

      const recordedStaff = new Set(existing.map((a) => a.staff.toString()));

      for (const staff of allStaff) {
        const staffId = staff._id.toString();

        if (recordedStaff.has(staffId)) continue;

        // 3️⃣ Check Leave (ensure dates in Leave model are also UTC-normalized)
        const onLeave = await Leave.findOne({
          staff: staffId,
          status: 'approved',
          startDate: { $lte: endOfDay },
          endDate: { $gte: startOfDay },
        });

        if (onLeave) {
          await Attendance.create({
            staff: staffId,
            date: startOfDay,
            status: 'pending', // Or 'leave' if you have that status
          });
          continue;
        }

        // 4️⃣ Mark ABSENT and Deduct
        // Since we are creating a NEW record here, we don't need findOneAndUpdate
        const absentRecord = await Attendance.create({
          staff: staffId,
          date: startOfDay,
          status: 'absent',
          salaryDeducted: true, // Mark true immediately since we call handleSalaryDeduction
        });

        await handleSalaryDeduction(staffId, startOfDay, 500, 'Absent');

        console.log(`💸 ${staff.name} marked absent. ₦500 deducted.`);
      }

      console.log('✅ Auto-absent job completed.');
    } catch (err) {
      console.error('❌ Auto-absent job error:', err);
    }
  });
}
