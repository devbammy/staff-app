import JobRun from '../models/JobRun.js';
import { env } from '../config/env.js';

/** A 'running' row older than this is treated as a crashed run and retried. */
const STALE_AFTER_MS = 30 * 60 * 1000;

export type RunOutcome<T> =
  { ran: true; result: T } | { ran: false; reason: 'already-done' | 'in-progress' };

/**
 * Run `work` at most once per (job, key), across restarts and instances. [D3]
 * - done → skipped
 * - running (fresh) → skipped (another instance or tick has it)
 * - running (stale) or failed → retried
 * The work itself must still be idempotent: a crash can happen mid-run.
 */
export const runOnce = async <T>(
  job: string,
  key: string,
  work: () => Promise<T>,
): Promise<RunOutcome<T>> => {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS);

  let claimed = false;
  try {
    // Fresh claim
    await JobRun.create({ job, key, status: 'running', startedAt: now });
    claimed = true;
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    // Existing row: take it over only if it failed or went stale
    const takeover = await JobRun.findOneAndUpdate(
      {
        job,
        key,
        $or: [
          { status: 'failed' },
          { status: 'running', startedAt: { $lt: staleBefore } },
        ],
      },
      { $set: { status: 'running', startedAt: now }, $unset: { error: 1 } },
    );
    claimed = Boolean(takeover);
    if (!claimed) {
      const existing = await JobRun.findOne({ job, key }).lean();
      return {
        ran: false,
        reason: existing?.status === 'done' ? 'already-done' : 'in-progress',
      };
    }
  }

  try {
    const result = await work();
    await JobRun.updateOne(
      { job, key },
      { $set: { status: 'done', finishedAt: new Date(), summary: result } },
    );
    return { ran: true, result };
  } catch (error) {
    await JobRun.updateOne(
      { job, key },
      { $set: { status: 'failed', finishedAt: new Date(), error: String(error) } },
    );
    if (!env.isTest) console.error(`❌ Job ${job} (${key}) failed:`, error);
    throw error;
  }
};
