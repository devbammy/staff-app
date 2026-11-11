import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import { LAGOS_TZ, isWeekendWorkDate, workDateOf } from '../lib/time.js';
import { runOnce } from '../lib/jobs.js';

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

/** Mark the weekend at most once per day; safe to call often. [D3] */
export const weekendTick = async (now = new Date()) => {
  const today = workDateOf(now);
  if (!isWeekendWorkDate(today))
    return { ran: false as const, reason: 'weekday' as const };
  return runOnce('weekend-mark', today.toISOString().slice(0, 10), () =>
    runWeekendMark(now),
  );
};

const tick = async () => {
  try {
    const outcome = await weekendTick();
    if (outcome.ran && outcome.result) {
      console.log(`✅ Weekend marked for ${outcome.result} staff`);
    }
  } catch (error) {
    console.error('❌ Auto weekend marking failed:', error);
  }
};

// Hourly on weekends (Lagos time) plus once on boot, so a sleeping free-tier
// instance still marks the day when it wakes [BUG-10][D3]
export default function startAutoWeekendJob() {
  cron.schedule('5 * * * 0,6', tick, { timezone: LAGOS_TZ });
  void tick();
}
