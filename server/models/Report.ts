import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const reportSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    department: { type: String, required: true },
    message: { type: String, required: true },
    fileUrl: { type: String, required: true },
    filePublicId: { type: String },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
  },
  { timestamps: true },
);

reportSchema.plugin(tenantPlugin);

export default mongoose.model('Report', reportSchema);
