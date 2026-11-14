import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * One person's review in a cycle [3.5]. Stages: self → manager →
 * calibration → done. The manager is fixed at launch (their line manager
 * then). Peer feedback is shown to the person without names.
 */
const ratingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, trim: true, maxlength: 1000 },
  },
  { _id: false },
);

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const appraisalSchema = new mongoose.Schema(
  {
    cycle: { type: mongoose.Schema.Types.ObjectId, ref: 'ReviewCycle', required: true },
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    stage: {
      type: String,
      enum: ['self', 'manager', 'calibration', 'done'],
      required: true,
    },
    self: {
      ratings: { type: [ratingSchema], default: undefined },
      summary: { type: String, trim: true, maxlength: 4000 },
      submittedAt: { type: Date },
    },
    managerReview: {
      ratings: { type: [ratingSchema], default: undefined },
      summary: { type: String, trim: true, maxlength: 4000 },
      // Overall 1–5 the manager proposes
      overall: { type: Number, min: 1, max: 5 },
      by: who,
      submittedAt: { type: Date },
    },
    peers: {
      type: [
        new mongoose.Schema(
          {
            reviewer: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Staff',
              required: true,
            },
            requestedBy: who,
            strengths: { type: String, trim: true, maxlength: 2000 },
            improvements: { type: String, trim: true, maxlength: 2000 },
            submittedAt: { type: Date },
          },
          { _id: true },
        ),
      ],
      default: [],
    },
    // Goals as they stood when the manager wrote the review
    goalsSnapshot: { type: mongoose.Schema.Types.Mixed },
    // Task and attendance figures for the period, at the manager review
    inputs: { type: mongoose.Schema.Types.Mixed },
    calibration: {
      finalRating: { type: Number, min: 1, max: 5 },
      note: { type: String, trim: true, maxlength: 1000 },
      by: who,
      at: { type: Date },
    },
    acknowledgedAt: { type: Date },
    employeeComment: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true },
);

appraisalSchema.index({ cycle: 1, staff: 1 }, { unique: true });
appraisalSchema.index({ manager: 1, stage: 1 });
// A person's own reviews, and reviews they were asked to give feedback on [Phase 4: found with scripts/query-plans.ts]
appraisalSchema.index({ staff: 1, createdAt: -1 });
appraisalSchema.index({ 'peers.reviewer': 1 });
appraisalSchema.plugin(tenantPlugin);

const Appraisal = mongoose.model('Appraisal', appraisalSchema);
export default Appraisal;
