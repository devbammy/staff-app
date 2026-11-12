import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A person's request to change their own personal or statutory details.
 * HR approves (the changes are applied to EmployeeProfile) or rejects it.
 * Sensitive values inside `changes` are already encrypted (lib/crypto.ts).
 */
export const CHANGE_REQUEST_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const;

const profileChangeRequestSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    changes: { type: mongoose.Schema.Types.Mixed, required: true },
    fields: { type: [String], default: [] },
    note: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: CHANGE_REQUEST_STATUSES,
      default: 'pending',
      index: true,
    },
    reviewedBy: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
      name: { type: String },
    },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, minimize: false },
);

profileChangeRequestSchema.plugin(tenantPlugin);

const ProfileChangeRequest = mongoose.model(
  'ProfileChangeRequest',
  profileChangeRequestSchema,
);
export default ProfileChangeRequest;
