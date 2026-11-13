import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Someone who has applied [3.6]. One record per email address, reused
 * when they apply again. The CV is a private file (signed links only).
 */
export const CANDIDATE_SOURCES = [
  'careers',
  'referral',
  'agency',
  'direct',
  'internal',
] as const;

const fileSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true },
    resourceType: { type: String, required: true },
    format: String,
    bytes: Number,
    originalName: String,
  },
  { _id: false },
);

const candidateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 30 },
    source: { type: String, enum: CANDIDATE_SOURCES, default: 'direct' },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    profileUrl: { type: String, trim: true, maxlength: 300 },
    cv: { type: fileSchema, default: null },
    // Set when hired
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
  },
  { timestamps: true },
);

candidateSchema.index({ organization: 1, email: 1 }, { unique: true });
candidateSchema.plugin(tenantPlugin);

const Candidate = mongoose.model('Candidate', candidateSchema);
export default Candidate;
