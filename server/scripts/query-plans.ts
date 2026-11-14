// Query-plan check for local tooling [Phase 4]. Never reads .env.
//
//   1. DEMO_PRINT_URI=1 npm run demo        (prints DEMO_MONGO_URI=...)
//   2. MONGO_URI=<that uri> npx tsx scripts/query-plans.ts on
//   3. click through the app / run the screen tour
//   4. MONGO_URI=<that uri> npx tsx scripts/query-plans.ts report
//
// "on" turns on the MongoDB profiler (all operations) and also runs the
// scheduled jobs once so their queries are captured. "report" lists every
// query shape that scanned a whole collection (COLLSCAN), grouped.
import mongoose from 'mongoose';

const uri = process.env.MONGO_URI;
if (!uri || !/127\.0\.0\.1|localhost/.test(uri)) {
  console.error('Set MONGO_URI to a local (demo) database.');
  process.exit(1);
}

const shape = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.length ? [shape(v[0])] : [];
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ('_bsontype' in o) return '?';
    return Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, shape(o[k])]),
    );
  }
  return '?';
};

const main = async () => {
  await mongoose.connect(uri);
  const db = mongoose.connection.db!;
  const mode = process.argv[2];
  if (mode === 'on') {
    await db.command({ profile: 0 });
    await db
      .collection('system.profile')
      .drop()
      .catch(() => undefined);
    await db.command({ profile: 2 });
    // Exercise the jobs against the demo data
    const { runLeaveAccrual } = await import('../cronJobs/leaveAccrual.js');
    await runLeaveAccrual();
    // Named run functions only: the default exports start cron schedules
    const { runAutoAbsent } = await import('../utils/autoAbsentJob.js');
    const { runWeekendMark } = await import('../cronJobs/autoWeekendMark.js');
    const { celebrationsTick: runCelebrations } =
      await import('../cronJobs/celebrations.js').catch(() => ({
        celebrationsTick: undefined,
      }));
    const now = new Date();
    await runAutoAbsent(now).catch((err) => console.log('auto-absent:', err.message));
    await runWeekendMark(now).catch((err) => console.log('weekend:', err.message));
    if (typeof runCelebrations === 'function') {
      await (runCelebrations as (d: Date) => Promise<unknown>)(now).catch(
        () => undefined,
      );
    }
    console.log('profiler on; jobs exercised');
  } else {
    const rows = await db
      .collection('system.profile')
      .find({
        planSummary: /COLLSCAN/,
        ns: { $not: /system\.|\.jobruns$|\.settings$|\.organizations$/ },
      })
      .toArray();
    const groups = new Map<string, { n: number; docsExamined: number }>();
    for (const r of rows) {
      const cmd = (r.command ?? {}) as Record<string, unknown>;
      const filter =
        cmd.filter ??
        cmd.query ??
        (cmd.pipeline as unknown[] | undefined)?.[0] ??
        cmd.q ??
        {};
      const key = `${r.ns} ${r.op} ${JSON.stringify(shape(filter))}`;
      const g = groups.get(key) ?? { n: 0, docsExamined: 0 };
      g.n += 1;
      g.docsExamined = Math.max(g.docsExamined, Number(r.docsExamined ?? 0));
      groups.set(key, g);
    }
    const out = [...groups.entries()].sort(
      (a, b) => b[1].docsExamined - a[1].docsExamined,
    );
    for (const [k, g] of out)
      console.log(`${String(g.docsExamined).padStart(6)} docs  x${g.n}  ${k}`);
    console.log(`${out.length} collection-scan shapes`);
  }
  await mongoose.disconnect();
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
