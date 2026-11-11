import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const departmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },

    teamLead: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },

    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Staff',
      },
    ],
  },
  { timestamps: true },
);

departmentSchema.plugin(tenantPlugin);

export default mongoose.model('Department', departmentSchema);
