import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A performance improvement plan [3.5]: objectives with measures, regular
 * check-ins, and an outcome. Seen by the person, their manager and HR.
 */
const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const pipSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    reason: { type: String, required: true, trim: true, maxlength: 2000 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    objectives: {
      type: [
        new mongoose.Schema(
          {
            title: { type: String, required: true, trim: true, maxlength: 200 },
            measure: { type: String, trim: true, maxlength: 400 },
            status: { type: String, enum: ['open', 'met', 'not_met'], default: 'open' },
          },
          { _id: true },
        ),
      ],
      validate: (v: unknown[]) => v.length > 0 && v.length <= 10,
    },
    checkIns: {
      type: [
        new mongoose.Schema(
          {
            date: { type: Date, required: true },
            note: { type: String, required: true, trim: true, maxlength: 2000 },
            by: who,
          },
          { _id: true },
        ),
      ],
      default: [],
    },
    status: {
      type: String,
      enum: ['active', 'passed', 'extended', 'failed', 'cancelled'],
      default: 'active',
    },
    outcomeNote: { type: String, trim: true, maxlength: 2000 },
    closedBy: who,
    closedAt: { type: Date },
    appraisal: { type: mongoose.Schema.Types.ObjectId, ref: 'Appraisal' },
    createdBy: who,
  },
  { timestamps: true },
);

pipSchema.plugin(tenantPlugin);

const Pip = mongoose.model('Pip', pipSchema);
export default Pip;
