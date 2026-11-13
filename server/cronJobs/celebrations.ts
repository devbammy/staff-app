import cron from 'node-cron';
import { LAGOS_TZ } from '../lib/time.js';
import { runOnce } from '../lib/jobs.js';
import { logger } from '../lib/logger.js';
import { lagosDayKey, sendCelebrationNotes } from '../services/engagementService.js';

/**
 * Birthday and work-anniversary notes [3.7]: once a day, from 08:00 Lagos.
 * runOnce makes a missed morning (sleeping free-tier instance) catch up
 * when it wakes, and never send twice.
 */
export const celebrationsTick = async (now = new Date()) => {
  // Not before 08:00 Lagos
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: LAGOS_TZ,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );
  if (hour < 8) return { ran: false as const, reason: 'too-early' as const };
  return runOnce('celebrations', lagosDayKey(now), () => sendCelebrationNotes(now));
};

const tick = async () => {
  try {
    await celebrationsTick();
  } catch (err) {
    logger.error({ err }, 'Celebrations job failed');
  }
};

export default function startCelebrationsJob() {
  cron.schedule('5 * * * *', tick, { timezone: LAGOS_TZ });
  void tick();
}
