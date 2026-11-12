import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A review round [3.5]: draft → open (self and manager reviews) →
 * calibration (HR settles final ratings) → closed (people see results).
 * The template is copied in at launch so later edits don't change it.
 */
export const CYCLE_STATUSES = ['draft', 'open', 'calibration', 'closed'] as const;

const reviewCycleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: ['quarterly', 'annual', 'custom'], required: true },
    // The period being reviewed (work dates)
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    selfDue: { type: Date },
    managerDue: { type: Date },
    template: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReviewTemplate',
      required: true,
    },
    templateSnapshot: { type: mongoose.Schema.Types.Mixed },
    // Empty = everyone active
    departments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Department' }],
    status: { type: String, enum: CYCLE_STATUSES, default: 'draft' },
    launchedAt: { type: Date },
    closedAt: { type: Date },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

reviewCycleSchema.plugin(tenantPlugin);

const ReviewCycle = mongoose.model('ReviewCycle', reviewCycleSchema);
export default ReviewCycle;
