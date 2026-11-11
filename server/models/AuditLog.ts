import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Append-only record of who changed what. Updates and deletes are blocked at
 * the model level; there is deliberately no API to edit or remove entries.
 */
const auditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true, index: true }, // e.g. 'payroll.generate'
    actor: {
      _id: false,
      type: { type: String, enum: ['admin', 'staff', 'system'], required: true },
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', index: true },
      email: String,
      name: String,
    },
    entity: {
      _id: false,
      type: { type: String, required: true, index: true }, // e.g. 'Staff', 'Payroll'
      id: { type: mongoose.Schema.Types.ObjectId, index: true },
      label: String, // human-readable, e.g. the staff member's name
    },
    // Only the fields that changed; secrets are redacted before saving
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
    meta: { type: mongoose.Schema.Types.Mixed },
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1 });

const blockMutation = function () {
  throw new Error('Audit log entries are append-only');
};
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const) {
  auditLogSchema.pre(op, blockMutation);
}

auditLogSchema.plugin(tenantPlugin);

const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export default AuditLog;
