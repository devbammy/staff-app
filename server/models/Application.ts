import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * One candidate applying for one requisition [3.6]. The pipeline:
 * applied → screening → interview → offer → hired, or rejected / withdrawn
 * at any point. Every move is kept in `history`.
 */
export const STAGES = [
  'applied',
  'screening',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
] as const;
export type Stage = (typeof STAGES)[number];
export const OPEN_STAGES: Stage[] = ['applied', 'screening', 'interview', 'offer'];

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const applicationSchema = new mongoose.Schema(
  {
    requisition: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Requisition',
      required: true,
    },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true },
    stage: { type: String, enum: STAGES, default: 'applied' },
    history: {
      type: [
        new mongoose.Schema(
          {
            stage: { type: String, enum: STAGES, required: true },
            at: { type: Date, required: true },
            by: who,
            note: { type: String, trim: true, maxlength: 1000 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    coverNote: { type: String, trim: true, maxlength: 4000 },
    rejectionReason: { type: String, trim: true, maxlength: 1000 },
    // Internal notes from HR and the hiring manager
    notes: {
      type: [
        new mongoose.Schema(
          {
            text: { type: String, required: true, trim: true, maxlength: 2000 },
            by: who,
            at: { type: Date, required: true },
          },
          { _id: true },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

applicationSchema.index({ requisition: 1, candidate: 1 }, { unique: true });
applicationSchema.index({ requisition: 1, stage: 1 });
applicationSchema.plugin(tenantPlugin);

const Application = mongoose.model('Application', applicationSchema);
export default Application;
