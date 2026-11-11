import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { resetSettingsCache } from '../services/settingsService.js';
import { DEFAULT_ORGANIZATION_ID } from '../models/Organization.js';
import { TEST_ADMIN_ID } from './helpers.js';

// A single-node replica set, so code paths that use transactions [D2] run
// for real in tests (a standalone server can't run transactions).
let replSet: MongoMemoryReplSet;
let adminHash: string;

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  // Build unique indexes (e.g. one attendance per staff per day) before tests run
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  adminHash = await bcrypt.hash(process.env.ADMIN_PASSWORD!, 4);
});

// Seed the super admin that adminCookie() signs in as. Inserted raw (hash
// precomputed) so it costs nothing per test and writes no audit entries.
beforeEach(async () => {
  await mongoose.connection.db!.collection('staffs').insertOne({
    _id: TEST_ADMIN_ID,
    name: 'Test Admin',
    email: process.env.ADMIN_EMAIL,
    password: adminHash,
    role: 'admin',
    adminRole: 'super_admin',
    status: 'active',
    mustChangePassword: false,
    organization: DEFAULT_ORGANIZATION_ID,
    createdAt: new Date('2020-01-01T00:00:00Z'),
    updatedAt: new Date('2020-01-01T00:00:00Z'),
  });
});

afterEach(async () => {
  resetSettingsCache();
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});
