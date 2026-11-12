import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Dated employment history: one row per lifecycle change (hire, confirmation,
 * promotion, transfer, suspension, exit…). Append-only; corrections are new
 * events. Written by services/employmentService.ts only.
 */
export const EMPLOYMENT_EVENT_TYPES = [
  'hired',
  'confirmed',
  'probation_extended',
  'promoted',
  'transferred',
  'salary_change',
  'suspended',
  'reinstated',
  'exited',
  'rejoined',
] as const;
export type EmploymentEventType = (typeof EMPLOYMENT_EVENT_TYPES)[number];

export const EXIT_REASONS = [
  'resignation',
  'termination',
  'end_of_contract',
  'retirement',
  'other',
] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];

const employmentEventSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    type: { type: String, enum: EMPLOYMENT_EVENT_TYPES, required: true },
    // Work date (UTC midnight of the Lagos day)
    effectiveDate: { type: Date, required: true },
    // What changed. Ids are stored as strings, with a label for display.
    changes: {
      type: [
        new mongoose.Schema(
          {
            field: { type: String, required: true },
            from: { type: mongoose.Schema.Types.Mixed },
            to: { type: mongoose.Schema.Types.Mixed },
            fromLabel: { type: String },
            toLabel: { type: String },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    exitReason: { type: String, enum: [...EXIT_REASONS, null], default: null },
    note: { type: String, trim: true, maxlength: 1000 },
    recordedBy: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
      name: { type: String },
    },
  },
  { timestamps: true },
);

employmentEventSchema.index({ staff: 1, effectiveDate: -1, createdAt: -1 });
employmentEventSchema.plugin(tenantPlugin);

const EmploymentEvent = mongoose.model('EmploymentEvent', employmentEventSchema);
export default EmploymentEvent;
