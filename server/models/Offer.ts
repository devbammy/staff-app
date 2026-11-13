import mongoose from 'mongoose';
import { EMPLOYMENT_TYPES } from './Staff.js';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A job offer [3.6]: draft → sent → accepted / declined / withdrawn.
 * The letter is generated from these fields (PDF). Hiring an accepted
 * offer creates the staff record, once.
 */
export const OFFER_STATUSES = [
  'draft',
  'sent',
  'accepted',
  'declined',
  'withdrawn',
] as const;

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const offerSchema = new mongoose.Schema(
  {
    application: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
    },
    requisition: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Requisition',
      required: true,
    },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true },
    jobTitle: { type: String, required: true, trim: true, maxlength: 120 },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    grade: { type: String, trim: true, maxlength: 40 },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'full_time' },
    // Monthly gross, ₦
    salary: { type: Number, required: true, min: 0 },
    startDate: { type: Date, required: true },
    probationMonths: { type: Number, min: 0, max: 12, default: 6 },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    location: { type: String, trim: true, maxlength: 120 },
    // Must reply by
    expiresAt: { type: Date },
    // Extra paragraph in the letter
    terms: { type: String, trim: true, maxlength: 4000 },
    status: { type: String, enum: OFFER_STATUSES, default: 'draft' },
    sentAt: Date,
    respondedAt: Date,
    responseNote: { type: String, trim: true, maxlength: 1000 },
    // The account created on hire
    hiredStaff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    createdBy: who,
  },
  { timestamps: true },
);

offerSchema.index({ application: 1, status: 1 });
offerSchema.plugin(tenantPlugin);

const Offer = mongoose.model('Offer', offerSchema);
export default Offer;
