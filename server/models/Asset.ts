import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Company equipment [3.8]: laptops, phones, ID cards and so on. Never
 * deleted: lost or retired items keep their history. Every move (assigned,
 * returned, repair, lost, retired) is appended to `history`.
 */
export const ASSET_CATEGORIES = [
  'laptop',
  'phone',
  'tablet',
  'monitor',
  'accessory',
  'id_card',
  'vehicle',
  'furniture',
  'other',
] as const;
export const ASSET_STATUSES = [
  'in_stock',
  'assigned',
  'in_repair',
  'lost',
  'retired',
] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const CONDITIONS = ['new', 'good', 'fair', 'poor', 'damaged'] as const;
export const ASSET_EVENTS = [
  'added',
  'assigned',
  'received',
  'returned',
  'repair',
  'repaired',
  'lost',
  'found',
  'retired',
  'updated',
] as const;

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const assetSchema = new mongoose.Schema(
  {
    // e.g. STO-LAP-0012
    tag: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: ASSET_CATEGORIES, required: true },
    make: { type: String, trim: true, maxlength: 60 },
    model: { type: String, trim: true, maxlength: 60 },
    serialNumber: { type: String, trim: true, maxlength: 80 },
    purchaseDate: Date,
    // ₦
    cost: { type: Number, min: 0 },
    supplier: { type: String, trim: true, maxlength: 120 },
    warrantyUntil: Date,
    condition: { type: String, enum: CONDITIONS, default: 'good' },
    status: { type: String, enum: ASSET_STATUSES, default: 'in_stock' },
    location: { type: String, trim: true, maxlength: 120 },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    assignedAt: Date,
    // The person confirmed they have it
    receivedAt: Date,
    notes: { type: String, trim: true, maxlength: 2000 },
    history: {
      type: [
        new mongoose.Schema(
          {
            event: { type: String, enum: ASSET_EVENTS, required: true },
            staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
            condition: { type: String, enum: CONDITIONS },
            note: { type: String, trim: true, maxlength: 1000 },
            by: who,
            at: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

assetSchema.index({ organization: 1, tag: 1 }, { unique: true });
assetSchema.index({ assignedTo: 1, status: 1 });
assetSchema.plugin(tenantPlugin);

const Asset = mongoose.model('Asset', assetSchema);
export default Asset;
