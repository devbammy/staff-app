import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    description: { type: String },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    // Role of the assigner ('Admin' | 'Manager'). Kept as a string for
    // backwards compatibility with existing rows.
    assignedBy: {
      type: String,
      enum: ['Admin', 'Manager'],
      required: true,
    },
    // The team lead who assigned it (null for admin-assigned and legacy
    // tasks). [BUG-07][BUG-19]
    assignedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'in-progress', 'completed'],
      default: 'pending',
    },
    comments: [
      {
        text: { type: String },
        author: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    dueDate: { type: Date },
  },
  { timestamps: true },
);

// "My tasks" and team task lists [Phase 4: found with scripts/query-plans.ts]
taskSchema.index({ assignedTo: 1, status: 1 });

taskSchema.plugin(tenantPlugin);

const Task = mongoose.model('Task', taskSchema);
export default Task;
