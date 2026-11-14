// Restore a backup into a database [Phase 4]. Never reads .env.
//
//   TARGET_URI="mongodb://…/startech_restore" BACKUP_PASSPHRASE="…" \
//     npx tsx scripts/restore.ts backups/startech-….ndjson.gz.enc
//
// Refuses to write into collections that already have data. To replace
// them (e.g. restoring production after an incident) add
//   --drop --confirm=<database name>
// Restore into a fresh database first, check it, then switch MONGO_URI.
import mongoose from 'mongoose';
import { restoreDatabase } from '../lib/backup.js';

const main = async () => {
  const file = process.argv.find((a, i) => i >= 2 && !a.startsWith('--'));
  if (!file) throw new Error('Pass the backup file to restore.');
  const uri = process.env.TARGET_URI;
  if (!uri) throw new Error('Set TARGET_URI (the database to restore into).');
  const drop = process.argv.includes('--drop');
  const confirm = process.argv.find((a) => a.startsWith('--confirm='))?.split('=')[1];

  const conn = await mongoose.createConnection(uri).asPromise();
  const name = conn.db!.databaseName;
  try {
    if (drop && confirm !== name) {
      throw new Error(
        `--drop replaces existing data. Add --confirm=${name} to go ahead.`,
      );
    }
    const started = Date.now();
    const restored = await restoreDatabase(conn.db!, file, {
      passphrase: process.env.BACKUP_PASSPHRASE,
      drop,
    });
    const docs = Object.values(restored).reduce((a, b) => a + b, 0);
    console.log(
      JSON.stringify(
        {
          ok: true,
          database: name,
          collections: Object.keys(restored).length,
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
  console.error(`Restore failed: ${err.message}`);
  process.exit(1);
});
