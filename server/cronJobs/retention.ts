import cron from 'node-cron';
import { LAGOS_TZ } from '../lib/time.js';
import { runOnce } from '../lib/jobs.js';
import { logger } from '../lib/logger.js';
import { lagosDayKey } from '../services/engagementService.js';
import { runRetention } from '../services/privacyService.js';

/**
 * Data retention clean-up [Phase 4]: once a day. runOnce catches up a
 * missed day when a sleeping free-tier instance wakes, and never runs twice.
 */
export const retentionTick = (now = new Date()) =>
  runOnce('retention', lagosDayKey(now), () => runRetention(now));

const tick = async () => {
  try {
    await retentionTick();
  } catch (err) {
    logger.error({ err }, 'Retention job failed');
  }
};

export default function startRetentionJob() {
  // Checked hourly; runOnce makes it once a day
  cron.schedule('25 * * * *', tick, { timezone: LAGOS_TZ });
  void tick();
}
