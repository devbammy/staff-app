import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A file in a person's document vault (offer letter, ID, certificates…).
 * Stored privately on Cloudinary (type 'authenticated'); downloads use a
 * short-lived signed URL (lib/storage.ts). Documents are archived, never
 * deleted.
 */
export const DOCUMENT_CATEGORIES = [
  'offer_letter',
  'contract',
  'id',
  'certificate',
  'policy',
  'other',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

const employeeDocumentSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    category: { type: String, enum: DOCUMENT_CATEGORIES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    publicId: { type: String, required: true },
    resourceType: { type: String, required: true },
    format: { type: String },
    bytes: { type: Number },
    mimeType: { type: String },
    originalName: { type: String },
    // Work date; null = doesn't expire
    expiresAt: { type: Date, default: null },
    // HR-only by default (e.g. disciplinary letters)
    visibleToEmployee: { type: Boolean, default: false },
    uploadedBy: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
      name: { type: String },
    },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Daily expiry reminders [Phase 4: found with scripts/query-plans.ts]
employeeDocumentSchema.index({ expiresAt: 1 });

employeeDocumentSchema.plugin(tenantPlugin);

const EmployeeDocument = mongoose.model('EmployeeDocument', employeeDocumentSchema);
export default EmployeeDocument;
