import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * One in-app notification for one person [3.7]: the bell in the header.
 * Written by services/notifyService.ts according to the person's
 * preferences. Old read items are pruned after 90 days.
 */
export const CATEGORIES = [
  'approvals',
  'announcements',
  'leave',
  'pay',
  'performance',
  'hiring',
  'helpdesk',
  'policies',
  'celebrations',
] as const;
export type Category = (typeof CATEGORIES)[number];

const inboxItemSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    category: { type: String, enum: CATEGORIES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, trim: true, maxlength: 1000 },
    // In-app path to open, e.g. /staff/leave
    link: { type: String, trim: true, maxlength: 300 },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

inboxItemSchema.index({ staff: 1, readAt: 1, createdAt: -1 });
// Read items disappear after 90 days; unread ones stay
inboxItemSchema.index(
  { readAt: 1 },
  {
    expireAfterSeconds: 90 * 24 * 60 * 60,
    partialFilterExpression: { readAt: { $type: 'date' } },
  },
);
inboxItemSchema.plugin(tenantPlugin);

const InboxItem = mongoose.model('InboxItem', inboxItemSchema);
export default InboxItem;
