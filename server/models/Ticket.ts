import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    senderRole: {
      type: String,
      enum: ['admin', 'staff'],
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

const ticketSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    category: {
      type: String,
      enum: ['displeasure', 'idea', 'feedback', 'technical', 'others'],
      default: 'others',
    },
    status: {
      type: String,
      enum: ['open', 'resolved', 'closed'],
      default: 'open',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    messages: [messageSchema],
  },
  { timestamps: true },
);

ticketSchema.plugin(tenantPlugin);

export default mongoose.model('Ticket', ticketSchema);
