import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    reviewer: {
      type: String, // Admin email or name
      required: true,
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      required: true,
    },
    comments: { type: String },
    period: { type: String, required: true }, // e.g., "2025-09" or "Q3-2025"
  },
  { timestamps: true },
);

reviewSchema.plugin(tenantPlugin);

const PerformanceReview = mongoose.model('PerformanceReview', reviewSchema);
export default PerformanceReview;
