import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import { LAGOS_TZ, workDateOf } from '../lib/time.js';
import { runOnce } from '../lib/jobs.js';
import { plansFor } from '../services/scheduleService.js';

/**
 * Record today for everyone whose day plan isn't a working day [3.2]:
 * 'weekend' on a rest day in their schedule, 'holiday' on a public holiday.
 * Upserts only (never overwrites a clock-in). Idempotent. Returns how many
 * people were marked.
 */
export const runWeekendMark = async (now = new Date()) => {
  const today = workDateOf(now);
  const staffList = await Staff.find(
    { role: { $ne: 'admin' }, status: { $ne: 'terminated' } },
    '_id schedule department',
  );
  const plans = await plansFor(staffList, today);

  const operations = staffList.flatMap((staff) => {
    const plan = plans.get(String(staff._id))!;
    if (plan.kind === 'work') return [];
    const status = (plan.kind === 'holiday' ? 'holiday' : 'weekend') as
      'holiday' | 'weekend';
    return [
      {
        updateOne: {
          filter: { staff: staff._id, date: today },
          update: { $setOnInsert: { staff: staff._id, date: today, status } },
          upsert: true,
        },
      },
    ];
  });

  if (operations.length > 0) await Attendance.bulkWrite(operations);
  return operations.length;
};

/** Mark rest days and holidays at most once per day; safe to call often. [D3] */
export const weekendTick = async (now = new Date()) =>
  runOnce('weekend-mark', workDateOf(now).toISOString().slice(0, 10), () =>
    runWeekendMark(now),
  );

const tick = async () => {
  try {
    const outcome = await weekendTick();
    if (outcome.ran && outcome.result) {
      console.log(`✅ Rest day or holiday marked for ${outcome.result} staff`);
    }
  } catch (error) {
    console.error('❌ Rest day marking failed:', error);
  }
};

// Hourly every day (Lagos time) plus once on boot, so a sleeping free-tier
// instance still marks the day when it wakes [BUG-10][D3][3.2]
export default function startAutoWeekendJob() {
  cron.schedule('5 * * * *', tick, { timezone: LAGOS_TZ });
  void tick();
}
