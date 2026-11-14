import crypto from 'node:crypto';
import fs from 'node:fs';
import { once } from 'node:events';
import readline from 'node:readline';
import { PassThrough, Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import mongoose from 'mongoose';

/**
 * Portable database backups [Phase 4]. Works on any MongoDB (including the
 * Atlas free tier, which has no automatic backups) with no extra tools.
 *
 * File: gzipped NDJSON of Extended JSON (keeps ObjectIds, dates, numbers
 * exactly), one header line per collection with its indexes, then its
 * documents. With a passphrase the whole file is encrypted:
 *   "STBK1" | salt(16) | iv(12) | AES-256-GCM ciphertext | tag(16)
 * The key comes from the passphrase with scrypt.
 */
type Db = NonNullable<mongoose.Connection['db']>;
const EJSON = mongoose.mongo.BSON.EJSON;
const MAGIC = Buffer.from('STBK1');
const SALT = 16;
const IV = 12;
const TAG = 16;

type Line =
  | { t: 'meta'; createdAt: string; db: string; version: 1 }
  | { t: 'collection'; name: string; indexes: unknown[]; count: number }
  | { t: 'doc'; c: string; d: unknown };

export interface BackupSummary {
  file: string;
  bytes: number;
  collections: Record<string, number>;
  encrypted: boolean;
}

const keyFrom = (passphrase: string, salt: Buffer) =>
  crypto.scryptSync(passphrase, salt, 32, {
    N: 2 ** 15,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });

const SKIP = /^system\./;

/** Write a backup of every collection in `db` to `file`. */
export const backupDatabase = async (
  db: Db,
  file: string,
  { passphrase }: { passphrase?: string } = {},
): Promise<BackupSummary> => {
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((n) => !SKIP.test(n))
    .sort();
  const counts: Record<string, number> = {};

  async function* lines() {
    const meta: Line = {
      t: 'meta',
      createdAt: new Date().toISOString(),
      db: db.databaseName,
      version: 1,
    };
    yield JSON.stringify(meta) + '\n';
    for (const name of collections) {
      const col = db.collection(name);
      const indexes = (await col.indexes()).filter((i) => i.name !== '_id_');
      const count = await col.countDocuments();
      counts[name] = count;
      yield EJSON.stringify(
        { t: 'collection', name, indexes, count },
        { relaxed: false },
      ) + '\n';
      for await (const d of col.find({}, { sort: { _id: 1 } })) {
        yield EJSON.stringify({ t: 'doc', c: name, d }, { relaxed: false }) + '\n';
      }
    }
  }

  const out = fs.createWriteStream(file);
  if (passphrase) {
    const salt = crypto.randomBytes(SALT);
    const iv = crypto.randomBytes(IV);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(passphrase, salt), iv);
    out.write(Buffer.concat([MAGIC, salt, iv]));
    await pipeline(Readable.from(lines()), zlib.createGzip(), cipher, out as Writable, {
      end: false,
    });
    out.end(cipher.getAuthTag());
    await once(out, 'finish');
  } else {
    await pipeline(Readable.from(lines()), zlib.createGzip(), out);
  }
  return {
    file,
    bytes: fs.statSync(file).size,
    collections: counts,
    encrypted: Boolean(passphrase),
  };
};

/** A readable stream of the backup's NDJSON (decrypted and gunzipped). */
const openBackup = (file: string, passphrase?: string): Readable => {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(MAGIC.length);
  fs.readSync(fd, head, 0, MAGIC.length, 0);
  const size = fs.fstatSync(fd).size;
  const encrypted = head.equals(MAGIC);
  if (!encrypted) {
    fs.closeSync(fd);
    return fs.createReadStream(file).pipe(zlib.createGunzip());
  }
  if (!passphrase) {
    fs.closeSync(fd);
    throw new Error('This backup is encrypted: set BACKUP_PASSPHRASE');
  }
  const header = Buffer.alloc(SALT + IV);
  fs.readSync(fd, header, 0, SALT + IV, MAGIC.length);
  const tag = Buffer.alloc(TAG);
  fs.readSync(fd, tag, 0, TAG, size - TAG);
  fs.closeSync(fd);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    keyFrom(passphrase, header.subarray(0, SALT)),
    header.subarray(SALT),
  );
  decipher.setAuthTag(tag);
  const body = fs.createReadStream(file, {
    start: MAGIC.length + SALT + IV,
    end: size - TAG - 1,
  });
  const out = new PassThrough();
  // A wrong passphrase or a damaged file fails the GCM check at the end
  pipeline(body, decipher, zlib.createGunzip(), out).catch((err) => out.destroy(err));
  return out;
};

export interface RestoreOptions {
  passphrase?: string;
  /** Drop collections that already exist in the target first. */
  drop?: boolean;
}

/**
 * Restore a backup into `db`. Refuses to write into collections that
 * already hold data unless `drop` is set. Indexes are recreated before
 * documents go in. Returns the documents restored per collection.
 */
export const restoreDatabase = async (
  db: Db,
  file: string,
  { passphrase, drop = false }: RestoreOptions = {},
) => {
  const stream = openBackup(file, passphrase);
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  const restored: Record<string, number> = {};
  const expected: Record<string, number> = {};
  let batch: unknown[] = [];
  let current: string | null = null;

  const flush = async () => {
    if (!current || !batch.length) return;
    await db.collection(current).insertMany(batch as never[], { ordered: false });
    restored[current] = (restored[current] ?? 0) + batch.length;
    batch = [];
  };

  for await (const raw of rl) {
    if (!raw.trim()) continue;
    const line = EJSON.parse(raw, { relaxed: false }) as Line;
    if (line.t === 'meta') continue;
    if (line.t === 'collection') {
      await flush();
      current = line.name;
      expected[line.name] = Number(line.count);
      restored[line.name] = 0;
      const col = db.collection(line.name);
      const exists = await col.countDocuments({}, { limit: 1 });
      if (exists && !drop) {
        throw new Error(
          `Collection "${line.name}" already has data. Restore into an empty database, or pass --drop.`,
        );
      }
      if (drop) await col.drop().catch(() => undefined);
      await db.createCollection(line.name).catch(() => undefined);
      for (const idx of line.indexes as Array<Record<string, unknown>>) {
        const { key, v: _v, ns: _ns, ...options } = idx;
        await col.createIndex(key as Record<string, 1 | -1>, options);
      }
      continue;
    }
    if (line.c !== current) throw new Error('Backup file is out of order');
    batch.push(line.d);
    if (batch.length >= 1000) await flush();
  }
  await flush();

  const mismatched = Object.keys(expected).filter((c) => expected[c] !== restored[c]);
  if (mismatched.length) {
    throw new Error(`Restore incomplete for: ${mismatched.join(', ')}`);
  }
  return restored;
};
