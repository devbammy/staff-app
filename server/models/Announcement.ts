import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * An announcement [3.7]. The audience (everyone, departments or job roles)
 * is resolved into `recipients` when it's posted, so read receipts count
 * against the people it was actually sent to. Some need an explicit
 * acknowledgement. Withdrawn ones stay on record.
 */
export const AUDIENCES = ['all', 'departments', 'roles'] as const;
export const TARGET_ROLES = ['staff', 'manager', 'siwes'] as const;

const receipt = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    audience: { type: String, enum: AUDIENCES, default: 'all' },
    departments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Department' }],
    roles: [{ type: String, enum: TARGET_ROLES }],
    recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Staff' }],
    reads: { type: [receipt], default: [] },
    requiresAck: { type: Boolean, default: false },
    acks: { type: [receipt], default: [] },
    pinned: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
    status: { type: String, enum: ['published', 'withdrawn'], default: 'published' },
    // 'hr' from the admin side; 'team' from a team lead to their department
    senderKind: { type: String, enum: ['hr', 'team'], required: true },
    sender: { id: mongoose.Schema.Types.ObjectId, name: String },
    withdrawnAt: Date,
  },
  { timestamps: true },
);

announcementSchema.index({ recipients: 1, createdAt: -1 });
announcementSchema.plugin(tenantPlugin);

const Announcement = mongoose.model('Announcement', announcementSchema);
export default Announcement;
