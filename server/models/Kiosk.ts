import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A reception device that shows a rotating QR code for clock-in [3.2][SEC-12].
 * The device authenticates with a token shown once at creation; only its
 * sha256 is stored. QR codes are derived from JWT_SECRET + kiosk id, so
 * nothing in the database is enough to forge one.
 */
const kioskSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    tokenHash: { type: String, required: true, select: false },
    active: { type: Boolean, default: true },
    lastSeenAt: { type: Date },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
    revokedAt: { type: Date },
  },
  { timestamps: true },
);

kioskSchema.plugin(tenantPlugin);

const Kiosk = mongoose.model('Kiosk', kioskSchema);
export default Kiosk;
