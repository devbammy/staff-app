import mongoose from 'mongoose';
import { CATEGORIES } from './InboxItem.js';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Per-person notification settings [3.7]: for each category, in-app and
 * email on or off. Missing categories use the defaults in notifyService.
 * Also whether colleagues see their birthday.
 */
const channel = new mongoose.Schema(
  { inApp: { type: Boolean, default: true }, email: { type: Boolean, default: true } },
  { _id: false },
);

const notificationPreferenceSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    channels: {
      type: Object.fromEntries(
        CATEGORIES.map((c) => [c, { type: channel, default: undefined }]),
      ),
      default: {},
    },
    showBirthday: { type: Boolean, default: true },
  },
  { timestamps: true },
);

notificationPreferenceSchema.index({ staff: 1 }, { unique: true });
notificationPreferenceSchema.plugin(tenantPlugin);

const NotificationPreference = mongoose.model(
  'NotificationPreference',
  notificationPreferenceSchema,
);
export default NotificationPreference;
