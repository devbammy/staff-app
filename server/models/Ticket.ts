import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

/**
 * A help desk ticket [3.7]: category, priority, an assignee, response and
 * resolution deadlines (from Settings → help desk), and a conversation where
 * agents can add internal notes the requester never sees.
 *
 * Status: open → in_progress → waiting (on the requester) → resolved →
 * closed. A requester's reply reopens a waiting or resolved ticket.
 */
export const TICKET_CATEGORIES = [
  'it',
  'hr',
  'payroll',
  'leave',
  'facilities',
  'idea',
  'feedback',
  'complaint',
  'other',
] as const;
// Older rows used these; they're still readable
const LEGACY_CATEGORIES = ['displeasure', 'technical', 'others'];
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const TICKET_STATUSES = [
  'open',
  'in_progress',
  'waiting',
  'resolved',
  'closed',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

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
    author: { id: mongoose.Schema.Types.ObjectId, name: String },
    // Agents only
    internal: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const ticketSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    category: {
      type: String,
      enum: [...TICKET_CATEGORIES, ...LEGACY_CATEGORIES],
      default: 'other',
    },
    priority: { type: String, enum: PRIORITIES, default: 'normal' },
    status: {
      type: String,
      enum: TICKET_STATUSES,
      default: 'open',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    messages: [messageSchema],
    responseDueAt: Date,
    resolveDueAt: Date,
    firstResponseAt: Date,
    resolvedAt: Date,
    closedAt: Date,
  },
  { timestamps: true },
);

ticketSchema.index({ status: 1, resolveDueAt: 1 });
ticketSchema.index({ createdBy: 1, createdAt: -1 });
ticketSchema.plugin(tenantPlugin);

export default mongoose.model('Ticket', ticketSchema);
