import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A person asking HR about their personal data (NDPA data subject
 * rights) [Phase 4]: a copy of it, a correction, deletion, or an objection
 * to how it's used. HR answers within `dueAt` (30 days).
 */
export const DATA_REQUEST_TYPES = [
  'access',
  'correction',
  'deletion',
  'objection',
  'other',
] as const;
export type DataRequestType = (typeof DATA_REQUEST_TYPES)[number];
export const DATA_REQUEST_STATUSES = ['open', 'done', 'refused'] as const;

export const DATA_REQUEST_DAYS = 30;

const dataRequestSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    type: { type: String, enum: DATA_REQUEST_TYPES, required: true },
    details: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: DATA_REQUEST_STATUSES, default: 'open' },
    dueAt: { type: Date, required: true },
    // What HR did, or why it was refused (shown to the person)
    response: { type: String, trim: true, maxlength: 2000 },
    handledBy: { id: mongoose.Schema.Types.ObjectId, name: String },
    handledAt: { type: Date },
  },
  { timestamps: true },
);

dataRequestSchema.index({ status: 1, dueAt: 1 });
dataRequestSchema.index({ staff: 1, createdAt: -1 });
dataRequestSchema.plugin(tenantPlugin);

const DataRequest = mongoose.model('DataRequest', dataRequestSchema);
export type DataRequestDoc = InstanceType<typeof DataRequest>;
export default DataRequest;
