// Backfill `organization` on existing rows. [D5]
//
//   MONGO_URI=... npx tsx scripts/backfill-organization.ts            # dry run
//   MONGO_URI=... npx tsx scripts/backfill-organization.ts --apply    # write
//
// Deliberately does NOT load .env: you must pass MONGO_URI on purpose.
// Run against production only with the owner's sign-off. Idempotent: rows
// that already have an organization are never touched.
import mongoose from 'mongoose';
import {
  DEFAULT_ORGANIZATION_ID,
  ensureDefaultOrganization,
} from '../models/Organization.js';

const COLLECTIONS = [
  'staffs',
  'departments',
  'attendances',
  'leaves',
  'payrolls',
  'salaryhistories',
  'tasks',
  'performancereviews',
  'notifications',
  'tickets',
  'reports',
];

export const backfillOrganization = async (apply: boolean) => {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Not connected');

  const results: Record<string, number> = {};
  for (const name of COLLECTIONS) {
    const filter = { organization: { $exists: false } };
    const col = db.collection(name);
    results[name] = apply
      ? (
          await col.updateMany(filter, {
            $set: { organization: DEFAULT_ORGANIZATION_ID },
          })
        ).modifiedCount
      : await col.countDocuments(filter);
  }
  if (apply) await ensureDefaultOrganization();
  return results;
};

const main = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('Set MONGO_URI explicitly for this command (.env is not read).');
    process.exit(1);
  }
  const apply = process.argv.includes('--apply');
  await mongoose.connect(uri);
  const results = await backfillOrganization(apply);
  console.log(apply ? 'Updated rows:' : 'Rows that would be updated (dry run):');
  console.table(results);
  await mongoose.disconnect();
};

// Run only when executed directly (tests import backfillOrganization)
if (process.argv[1]?.includes('backfill-organization')) main();
