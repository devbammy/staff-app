import cron from 'node-cron';
import { LAGOS_TZ } from '../lib/time.js';
import { logger } from '../lib/logger.js';
import { runDueSchedules } from '../services/reportScheduleService.js';

/**
 * Scheduled email reports [3.9]: hourly; each schedule sends once on its
 * day from 07:00 Lagos. A sleeping free-tier instance catches up when it
 * wakes (runOnce per schedule per day).
 */
const tick = async () => {
  try {
    await runDueSchedules();
  } catch (err) {
    logger.error({ err }, 'Report schedule job failed');
  }
};

export default function startReportScheduleJob() {
  cron.schedule('20 * * * *', tick, { timezone: LAGOS_TZ });
  void tick();
}
