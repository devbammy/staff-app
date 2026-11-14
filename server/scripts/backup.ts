// Back up the database to one file [Phase 4]. Never reads .env: pass the
// connection string explicitly.
//
//   MONGO_URI="mongodb+srv://…" BACKUP_PASSPHRASE="…" npx tsx scripts/backup.ts [out-dir]
//
// Writes startech-YYYY-MM-DDTHH-MM.ndjson.gz(.enc) and prints a summary.
// Use a read-only database user for backups.
import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { backupDatabase } from '../lib/backup.js';

const main = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('Set MONGO_URI (the database to back up).');
  const passphrase = process.env.BACKUP_PASSPHRASE;
  if (!passphrase && !process.env.BACKUP_ALLOW_PLAIN) {
    throw new Error(
      'Set BACKUP_PASSPHRASE: backups hold personal data and must be encrypted. (BACKUP_ALLOW_PLAIN=1 to skip, local tests only.)',
    );
  }
  const dir = process.argv[2] ?? 'backups';
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(':', '-');
  const file = path.join(dir, `startech-${stamp}.ndjson.gz${passphrase ? '.enc' : ''}`);

  const conn = await mongoose.createConnection(uri).asPromise();
  const started = Date.now();
  try {
    const summary = await backupDatabase(conn.db!, file, { passphrase });
    const docs = Object.values(summary.collections).reduce((a, b) => a + b, 0);
    console.log(
      JSON.stringify(
        {
          ok: true,
          file: summary.file,
          kb: Math.round(summary.bytes / 1024),
          encrypted: summary.encrypted,
          collections: Object.keys(summary.collections).length,
          documents: docs,
          seconds: (Date.now() - started) / 1000,
        },
        null,
        2,
      ),
    );
  } finally {
    await conn.close();
  }
};

main().catch((err) => {
  console.error(`Backup failed: ${err.message}`);
  process.exit(1);
});
