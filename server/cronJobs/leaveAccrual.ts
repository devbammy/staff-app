import cron from 'node-cron';
import Staff from '../models/Staff.js';
import { LAGOS_TZ, workDateOf } from '../lib/time.js';
import { runOnce } from '../lib/jobs.js';
import { listPolicies } from '../services/leavePolicyService.js';
import { ensureYear } from '../services/leaveBalanceService.js';

/**
 * Write the day's leave accruals, year-end carry-over and expiries for
 * everyone [3.3]. Balances are also brought up to date whenever they're
 * read, so this only keeps the ledger current for reports. Idempotent.
 */
export const runLeaveAccrual = async (now = new Date()) => {
  const today = workDateOf(now);
  const year = today.getUTCFullYear();
  const [people, policies] = await Promise.all([
    Staff.find({ role: { $ne: 'admin' }, status: { $ne: 'terminated' } })
      .select('startDate createdAt gender employmentStage')
      .lean(),
    listPolicies(),
  ]);
  let done = 0;
  for (const person of people) {
    for (const policy of policies) {
      try {
        await ensureYear(person, policy, year, today);
      } catch (error) {
        console.error(
          `❌ Leave accrual failed for ${person._id} (${policy.code}):`,
          error,
        );
      }
    }
    done += 1;
  }
  return done;
};

export const leaveAccrualTick = (now = new Date()) =>
  runOnce('leave-accrual', workDateOf(now).toISOString().slice(0, 10), () =>
    runLeaveAccrual(now),
  );

const tick = async () => {
  try {
    await leaveAccrualTick();
  } catch (error) {
    console.error('❌ Leave accrual job error:', error);
  }
};

// Hourly (cheap once the day is done) plus on boot [D3]
export default function startLeaveAccrualJob() {
  cron.schedule('15 * * * *', tick, { timezone: LAGOS_TZ });
  void tick();
}
