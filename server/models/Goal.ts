import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A goal or OKR for one person [3.5]. With key results, progress is their
 * average completion; without, it's set by hand. Goals due in a review
 * period are shown in (and snapshotted into) that review.
 */
const goalSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000 },
    keyResults: {
      type: [
        new mongoose.Schema(
          {
            title: { type: String, required: true, trim: true, maxlength: 160 },
            target: { type: Number, required: true },
            current: { type: Number, default: 0 },
            unit: { type: String, trim: true, maxlength: 20 },
          },
          { _id: true },
        ),
      ],
      default: [],
    },
    // 0–100; computed from key results when there are any
    progress: { type: Number, default: 0, min: 0, max: 100 },
    weight: { type: Number, default: 1, min: 0, max: 100 },
    dueDate: { type: Date },
    status: { type: String, enum: ['active', 'done', 'dropped'], default: 'active' },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

goalSchema.plugin(tenantPlugin);

const Goal = mongoose.model('Goal', goalSchema);
export default Goal;
