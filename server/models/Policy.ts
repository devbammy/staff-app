import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * An HR policy document [3.7] and who has acknowledged which version.
 * The file is either a path the client serves (`/Rules_….pdf` in
 * client/public) or a private upload (signed links only). Publishing a
 * new version asks everyone to acknowledge again.
 */
const fileSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true },
    resourceType: { type: String, required: true },
    format: String,
    bytes: Number,
  },
  { _id: false },
);

const policySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    summary: { type: String, trim: true, maxlength: 1000 },
    // Seeded policies only: which built-in file this is
    key: { type: String, trim: true, maxlength: 60 },
    url: { type: String, trim: true, maxlength: 300 },
    file: { type: fileSchema, default: null },
    version: { type: Number, default: 1, min: 1 },
    versionNote: { type: String, trim: true, maxlength: 500 },
    requiresAck: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    publishedAt: { type: Date, required: true },
    publishedBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);
policySchema.index({ key: 1 }, { unique: true, sparse: true });
policySchema.plugin(tenantPlugin);
const Policy = mongoose.model('Policy', policySchema);
export default Policy;

const policyAckSchema = new mongoose.Schema(
  {
    policy: { type: mongoose.Schema.Types.ObjectId, ref: 'Policy', required: true },
    version: { type: Number, required: true },
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    at: { type: Date, required: true },
  },
  { timestamps: false },
);
policyAckSchema.index({ policy: 1, version: 1, staff: 1 }, { unique: true });
policyAckSchema.index({ staff: 1 });
policyAckSchema.plugin(tenantPlugin);
export const PolicyAck = mongoose.model('PolicyAck', policyAckSchema);
