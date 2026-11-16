import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Named sequences that must never repeat, such as staff numbers.
 * Incremented atomically with $inc, so two requests can't get the same value.
 */
const counterSchema = new mongoose.Schema({
  key: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
counterSchema.plugin(tenantPlugin);
counterSchema.index({ organization: 1, key: 1 }, { unique: true });

const Counter = mongoose.model('Counter', counterSchema);
export default Counter;
