import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../app.js';
import EmployeeProfile from '../models/EmployeeProfile.js';
import Attendance from '../models/Attendance.js';
import { backupDatabase, restoreDatabase } from '../lib/backup.js';
import { decryptValue, encryptValue } from '../lib/crypto.js';
import { createStaff, staffCookie } from './helpers.js';

/**
 * The restore drill [Phase 4]: back up a database with real records,
 * restore it into an empty one, and check nothing changed (types, counts,
 * indexes, encrypted fields, and that the app can read it).
 */
const EJSON = mongoose.mongo.BSON.EJSON;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stb-'));
const file = (n: string) => path.join(tmp, n);
const drillDb = () => mongoose.connection.useDb('restore_drill', { useCache: false }).db!;

afterEach(async () => {
  await drillDb().dropDatabase();
});

const seed = async () => {
  const staff = await createStaff({ name: 'Ngozi Eze', salary: 450000 });
  const tax = encryptValue('98765432109');
  await EmployeeProfile.create({
    staff: staff._id,
    taxId: { enc: tax.enc, last4: '2109' },
  });
  await Attendance.create({
    staff: staff._id,
    date: new Date('2026-11-03T00:00:00Z'),
    status: 'late',
    clockInTime: new Date('2026-11-03T08:31:00Z'),
  });
  // An audited write, so the audit log is part of the drill
  await request(app)
    .post('/api/auth/change-password')
    .set('Cookie', staffCookie(staff))
    .send({ currentPassword: 'password123', newPassword: 'newpass123' });
  return staff;
};

const snapshot = async (db: NonNullable<mongoose.Connection['db']>) => {
  const out: Record<string, string> = {};
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith('system.')) continue;
    const docs = await db
      .collection(name)
      .find({}, { sort: { _id: 1 } })
      .toArray();
    out[name] = EJSON.stringify(docs, { relaxed: false });
  }
  return out;
};

describe('backup and restore drill [Phase 4]', () => {
  it('restores an encrypted backup exactly', async () => {
    const staff = await seed();
    const source = mongoose.connection.db!;
    const summary = await backupDatabase(source, file('drill.enc'), {
      passphrase: 'correct horse battery staple',
    });
    expect(summary.encrypted).toBe(true);
    expect(summary.collections.staffs).toBeGreaterThanOrEqual(2);
    // Encrypted: no readable personal data in the file
    const raw = fs.readFileSync(file('drill.enc'));
    expect(raw.subarray(0, 5).toString()).toBe('STBK1');
    expect(raw.includes(Buffer.from('Ngozi'))).toBe(false);

    const target = drillDb();
    const restored = await restoreDatabase(target, file('drill.enc'), {
      passphrase: 'correct horse battery staple',
    });
    expect(restored).toEqual(summary.collections);
    // Same documents, same BSON types (ObjectIds, dates, numbers)
    expect(await snapshot(target)).toEqual(await snapshot(source));

    // Indexes came back (unique email, attendance per day)
    const staffIdx = await target.collection('staffs').indexes();
    expect(staffIdx.some((i) => i.key.email === 1 && i.unique)).toBe(true);
    const attIdx = await target.collection('attendances').indexes();
    expect(attIdx.some((i) => i.key.staff === 1 && i.key.date === 1 && i.unique)).toBe(
      true,
    );

    // Encrypted fields still decrypt with the same FIELD_ENCRYPTION_KEY
    const profile = await target
      .collection('employeeprofiles')
      .findOne({ staff: staff._id });
    expect(decryptValue(profile!.taxId)).toBe('98765432109');
    expect(await target.collection('auditlogs').countDocuments()).toBeGreaterThan(0);
  });

  it('refuses a wrong passphrase', async () => {
    await seed();
    await backupDatabase(mongoose.connection.db!, file('wrong.enc'), {
      passphrase: 'right',
    });
    await expect(
      restoreDatabase(drillDb(), file('wrong.enc'), { passphrase: 'wrong' }),
    ).rejects.toThrow();
  });

  it('never overwrites data unless told to', async () => {
    await seed();
    await backupDatabase(mongoose.connection.db!, file('plain.gz'));
    const target = drillDb();
    await restoreDatabase(target, file('plain.gz'));
    await expect(restoreDatabase(target, file('plain.gz'))).rejects.toThrow(
      /already has data/,
    );
    const again = await restoreDatabase(target, file('plain.gz'), { drop: true });
    expect(again.staffs).toBeGreaterThanOrEqual(2);
    expect(await target.collection('staffs').countDocuments()).toBe(again.staffs);
  });

  it('needs the passphrase for an encrypted backup', async () => {
    await seed();
    await backupDatabase(mongoose.connection.db!, file('locked.enc'), {
      passphrase: 'p',
    });
    await expect(restoreDatabase(drillDb(), file('locked.enc'))).rejects.toThrow(
      /BACKUP_PASSPHRASE/,
    );
  });
});

describe('staging safety [Phase 4]', () => {
  it('redirects every email when EMAIL_REDIRECT_TO is set', async () => {
    const { sendEmail, sentEmails } = await import('../lib/email.js');
    process.env.EMAIL_REDIRECT_TO = 'qa@startech.test';
    try {
      sentEmails().length = 0;
      await sendEmail({
        to: 'real.person@startech.test',
        subject: 'Your payslip',
        text: 'x',
      });
      expect(sentEmails()[0]).toMatchObject({
        to: 'qa@startech.test',
        subject: '[test → real.person@startech.test] Your payslip',
      });
    } finally {
      delete process.env.EMAIL_REDIRECT_TO;
    }
  });

  it('reports the environment and commit in the health check', async () => {
    process.env.RENDER_GIT_COMMIT = 'abcdef1234567890';
    process.env.APP_ENV = 'staging';
    try {
      const res = await request(app).get('/api/health');
      expect(res.body).toMatchObject({ status: 'ok', env: 'staging', commit: 'abcdef1' });
    } finally {
      delete process.env.RENDER_GIT_COMMIT;
      delete process.env.APP_ENV;
    }
  });
});
