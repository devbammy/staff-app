import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import Organization, { DEFAULT_ORGANIZATION_ID } from '../models/Organization.js';
import Staff from '../models/Staff.js';
import Ticket from '../models/Ticket.js';
import { backfillOrganization } from '../scripts/backfill-organization.js';
import { createStaff } from './helpers.js';

describe('tenant-ready data [D5]', () => {
  it('new records get the default organization', async () => {
    const s = await createStaff();
    expect(String(s.get('organization'))).toBe(String(DEFAULT_ORGANIZATION_ID));
  });

  it('embedded subdocuments do not get the field', async () => {
    const s = await createStaff();
    const t = await Ticket.create({
      title: 't',
      createdBy: s._id,
      messages: [{ senderRole: 'staff', message: 'hi' }],
    });
    const raw = await mongoose.connection
      .db!.collection('tickets')
      .findOne({ _id: t._id });
    expect(raw.organization).toBeDefined();
    expect(raw.messages[0].organization).toBeUndefined();
  });

  it('backfill dry-run counts, apply writes, and is idempotent', async () => {
    // Simulate legacy rows written before the field existed
    await mongoose.connection.db!.collection('staffs').insertMany([
      { name: 'Old A', email: 'a@old', password: 'x' },
      { name: 'Old B', email: 'b@old', password: 'x' },
    ]);

    expect((await backfillOrganization(false)).staffs).toBe(2);
    expect(await Staff.countDocuments({ organization: { $exists: false } })).toBe(2);

    expect((await backfillOrganization(true)).staffs).toBe(2);
    // The two legacy rows plus the admin seeded by tests/setup.ts
    expect(await Staff.countDocuments({ organization: DEFAULT_ORGANIZATION_ID })).toBe(3);
    expect(await Staff.countDocuments({ organization: { $exists: false } })).toBe(0);
    expect(await Organization.exists({ _id: DEFAULT_ORGANIZATION_ID })).toBeTruthy();

    expect((await backfillOrganization(true)).staffs).toBe(0);
  });
});
