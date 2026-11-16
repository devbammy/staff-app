import mongoose, { type InferSchemaType } from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * One issued staff ID card [ID cards]. The PDF isn't stored: it's drawn
 * from the person's current details. `details` records what was on the card
 * when it was issued, so a later change (name, title, department, photo)
 * shows "needs reissue". `token` is the random code behind the QR verify link.
 */
export const ID_CARD_STATUSES = ['active', 'replaced', 'revoked'] as const;
export type IdCardStatus = (typeof ID_CARD_STATUSES)[number];

const actorSchema = new mongoose.Schema(
  { id: { type: String }, name: { type: String } },
  { _id: false },
);

const idCardSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    version: { type: Number, required: true },
    token: { type: String, required: true },
    status: { type: String, enum: ID_CARD_STATUSES, default: 'active' },
    details: {
      name: { type: String },
      jobTitle: { type: String, default: null },
      department: { type: String, default: null },
      staffNumber: { type: String, default: null },
      photoVersion: { type: Number, default: null },
    },
    issuedAt: { type: Date, required: true },
    issuedBy: { type: actorSchema },
    printedAt: { type: Date, default: null },
    printedBy: { type: actorSchema, default: undefined },
    // The asset register entry made when it was printed
    asset: { type: mongoose.Schema.Types.ObjectId, ref: 'Asset', default: null },
    endedAt: { type: Date, default: null },
    endReason: { type: String, default: null },
  },
  { timestamps: true },
);
idCardSchema.plugin(tenantPlugin);
idCardSchema.index({ token: 1 }, { unique: true });
idCardSchema.index({ staff: 1, version: -1 }, { unique: true });
// "Cards waiting to be printed" for batch printing
idCardSchema.index({ status: 1, printedAt: 1 });

export type IdCardFields = InferSchemaType<typeof idCardSchema>;
const IdCard = mongoose.model('IdCard', idCardSchema);
export default IdCard;
