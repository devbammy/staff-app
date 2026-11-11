import mongoose from 'mongoose';
import { DEFAULT_ORGANIZATION_ID } from './Organization.js';

/**
 * HR-editable configuration, one document per organization. `data` is
 * validated with validation/settingsSchemas.ts on every write; reads merge
 * it over the built-in defaults (services/settingsService.ts).
 */
const settingSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: DEFAULT_ORGANIZATION_ID,
      unique: true,
    },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedBy: { type: String },
  },
  { timestamps: true, minimize: false },
);

const Setting = mongoose.model('Setting', settingSchema);
export default Setting;
