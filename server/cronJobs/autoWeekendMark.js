import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';

// 🕒 Lagos local midnight
const today0 = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

// 🕒 Daily Cron — runs at midnight Lagos time (UTC+1)
export default function startAutoWeekendJob() {
  // ⏰ Runs daily at 00:05 (UTC).
  // If your server is UTC, this is 1:05 AM Lagos time.
  cron.schedule('5 0 * * *', async () => {
    try {
      const today = today0();
      const day = today.getUTCDay(); // 👈 Use UTC Day

      // 0 = Sunday, 6 = Saturday
      if (day !== 0 && day !== 6) return;

      const staffList = await Staff.find({}, '_id');

      // Optimization: Using bulkWrite is much faster than a loop for large staff lists
      const operations = staffList.map((staff) => ({
        updateOne: {
          filter: { staff: staff._id, date: today },
          update: {
            $setOnInsert: { staff: staff._id, date: today, status: 'weekend' },
          },
          upsert: true,
        },
      }));

      if (operations.length > 0) {
        await Attendance.bulkWrite(operations);
      }

      console.log(`✅ Weekend marked for staff in UTC: ${today.toISOString()}`);
    } catch (error) {
      console.error('❌ Auto weekend marking failed:', error);
    }
  });
}
