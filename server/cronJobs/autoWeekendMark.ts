import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import { LAGOS_TZ, isWeekendWorkDate, workDateOf } from '../lib/time.js';

/** Upsert a 'weekend' record for every active staff member. Idempotent. */
export const runWeekendMark = async (now = new Date()) => {
  const today = workDateOf(now);
  if (!isWeekendWorkDate(today)) return 0;

  const staffList = await Staff.find(
    { role: { $ne: 'admin' }, status: { $ne: 'terminated' } },
    '_id',
  );

  const operations = staffList.map((staff) => ({
    updateOne: {
      filter: { staff: staff._id, date: today },
      update: {
        $setOnInsert: { staff: staff._id, date: today, status: 'weekend' },
      },
      upsert: true,
    },
  }));

  if (operations.length > 0) await Attendance.bulkWrite(operations);
  return operations.length;
};

// Daily at 00:05 Lagos time [BUG-10]
export default function startAutoWeekendJob() {
  cron.schedule(
    '5 0 * * *',
    async () => {
      try {
        const count = await runWeekendMark();
        if (count) console.log(`✅ Weekend marked for ${count} staff`);
      } catch (error) {
        console.error('❌ Auto weekend marking failed:', error);
      }
    },
    { timezone: LAGOS_TZ },
  );
}
