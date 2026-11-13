import mongoose from 'mongoose';
import { EMPLOYMENT_TYPES } from './Staff.js';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A request to hire [3.6]: draft → pending (approval) → approved → open
 * (taking applications) → filled or closed. Rejected requests can be
 * edited and sent again. A public posting shows on the careers page.
 */
export const REQUISITION_STATUSES = [
  'draft',
  'pending',
  'approved',
  'rejected',
  'open',
  'on_hold',
  'filled',
  'closed',
] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const requisitionSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    hiringManager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    headcount: { type: Number, min: 1, max: 50, default: 1 },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'full_time' },
    grade: { type: String, trim: true, maxlength: 40 },
    // Monthly gross, ₦
    salaryMin: { type: Number, min: 0 },
    salaryMax: { type: Number, min: 0 },
    location: { type: String, trim: true, maxlength: 120 },
    reason: { type: String, enum: ['new_role', 'replacement'], default: 'new_role' },
    justification: { type: String, trim: true, maxlength: 2000 },
    // Shown on the posting
    description: { type: String, trim: true, maxlength: 8000 },
    requirements: { type: String, trim: true, maxlength: 4000 },
    status: { type: String, enum: REQUISITION_STATUSES, default: 'draft' },
    decision: {
      by: who,
      at: Date,
      note: { type: String, trim: true, maxlength: 1000 },
    },
    // Careers page: only open + public postings are listed
    public: { type: Boolean, default: false },
    slug: { type: String, trim: true },
    postedAt: Date,
    closedAt: Date,
    hired: { type: Number, default: 0 },
    requestedBy: who,
  },
  { timestamps: true },
);

requisitionSchema.index({ slug: 1 }, { unique: true, sparse: true });
requisitionSchema.index({ status: 1 });
requisitionSchema.plugin(tenantPlugin);

const Requisition = mongoose.model('Requisition', requisitionSchema);
export default Requisition;
