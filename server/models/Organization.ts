import mongoose from 'mongoose';

/**
 * A company using the system. Today there is exactly one (StarTech), with a
 * fixed id, so every record can carry `organization` from day one and
 * multi-company support later is "scope queries", not a data migration. [D5]
 */
export const DEFAULT_ORGANIZATION_ID = new mongoose.Types.ObjectId(
  '000000000000000000000001',
);

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    timezone: { type: String, default: 'Africa/Lagos' },
    currency: { type: String, default: 'NGN' },
  },
  { timestamps: true },
);

const Organization = mongoose.model('Organization', organizationSchema);
export default Organization;

/** Make sure the default organization exists. Idempotent; called on boot. */
export const ensureDefaultOrganization = async (): Promise<void> => {
  await Organization.updateOne(
    { _id: DEFAULT_ORGANIZATION_ID },
    { $setOnInsert: { name: 'StarTech One', slug: 'startech' } },
    { upsert: true },
  );
};
