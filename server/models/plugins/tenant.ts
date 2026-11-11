import mongoose, { type Schema } from 'mongoose';
import { DEFAULT_ORGANIZATION_ID } from '../Organization.js';

/**
 * Adds `organization` to a top-level schema. [D5]
 * Single-company today: it defaults to DEFAULT_ORGANIZATION_ID and queries
 * are not scoped yet. When multi-company arrives, scope queries by the
 * signed-in user's organization and widen unique indexes to include it.
 *
 * Apply per schema (`schema.plugin(tenantPlugin)`), never globally, so
 * embedded subdocuments don't get the field.
 */
export const tenantPlugin = (schema: Schema): void => {
  schema.add({
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: DEFAULT_ORGANIZATION_ID,
      index: true,
    },
  });
};
