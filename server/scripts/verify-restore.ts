// Check a restored database before switching the app to it [Phase 4].
// Never reads .env.
//
//   TARGET_URI="mongodb://…/startech_restore" FIELD_ENCRYPTION_KEY="…" \
//     npx tsx scripts/verify-restore.ts
//
// Runs the real app against TARGET_URI (no jobs, no listening port) and
// checks: health endpoint, key collections have data, the newest payroll
// month, and that FIELD_ENCRYPTION_KEY still decrypts stored identifiers.
import mongoose from 'mongoose';
import request from 'supertest';

process.env.NODE_ENV ??= 'production';
process.env.JWT_SECRET ??= 'verify-restore-only';
process.env.KEEP_ALIVE = 'false';

const main = async () => {
  const uri = process.env.TARGET_URI;
  if (!uri) throw new Error('Set TARGET_URI (the restored database).');
  await mongoose.connect(uri);
  const { default: app } = await import('../app.js');
  const { decryptValue, isEncryptionConfigured } = await import('../lib/crypto.js');
  const db = mongoose.connection.db!;
  const checks: Array<[string, boolean, string]> = [];

  const health = await request(app).get('/api/health');
  checks.push(['API health', health.status === 200, `HTTP ${health.status}`]);

  for (const name of ['staffs', 'attendances', 'payrolls', 'auditlogs']) {
    const n = await db.collection(name).countDocuments();
    checks.push([`${name} has data`, n > 0, `${n} documents`]);
  }
  // No settings row just means the defaults are in use
  const settings = await db.collection('settings').countDocuments();
  checks.push(['settings', true, settings ? 'saved settings found' : 'defaults in use']);
  const lastRun = await db
    .collection('payrollruns')
    .find()
    .sort({ month: -1 })
    .limit(1)
    .next();
  checks.push([
    'newest payroll month',
    true,
    lastRun ? String(lastRun.month) : 'none yet',
  ]);

  const profile = await db.collection('employeeprofiles').findOne({
    $or: [{ taxId: { $exists: true } }, { 'bank.accountNumber': { $exists: true } }],
  });
  if (!profile) {
    checks.push(['encrypted fields', true, 'no encrypted identifiers stored yet']);
  } else if (!isEncryptionConfigured()) {
    checks.push([
      'encrypted fields',
      false,
      'set FIELD_ENCRYPTION_KEY to check it decrypts',
    ]);
  } else {
    let ok = false;
    try {
      ok = Boolean(decryptValue(profile.taxId ?? profile.bank?.accountNumber));
    } catch {
      ok = false;
    }
    checks.push(['encrypted fields decrypt', ok, ok ? 'key matches' : 'WRONG KEY']);
  }

  for (const [name, ok, detail] of checks) {
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(26)} ${detail}`);
  }
  await mongoose.disconnect();
  if (checks.some(([, ok]) => !ok)) process.exit(1);
};

main().catch((err) => {
  console.error(`Verify failed: ${err.message}`);
  process.exit(1);
});
