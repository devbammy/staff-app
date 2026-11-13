import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Onboarding and offboarding checklists [3.6], and the templates they are
 * made from. Each item has an owner (who ticks it) and a due date relative
 * to the start date (onboarding) or last day (offboarding).
 */
export const CHECKLIST_KINDS = ['onboarding', 'offboarding'] as const;
export type ChecklistKind = (typeof CHECKLIST_KINDS)[number];
export const ITEM_OWNERS = [
  'hr',
  'it',
  'manager',
  'buddy',
  'employee',
  'finance',
] as const;
export type ItemOwner = (typeof ITEM_OWNERS)[number];

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const templateItem = {
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 600 },
  owner: { type: String, enum: ITEM_OWNERS, required: true },
  // Days from the start date / last day (negative = before)
  dueOffsetDays: { type: Number, min: -90, max: 180, default: 0 },
};

const checklistTemplateSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: CHECKLIST_KINDS, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    items: {
      type: [new mongoose.Schema(templateItem, { _id: true })],
      validate: (v: unknown[]) => v.length > 0 && v.length <= 40,
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
checklistTemplateSchema.plugin(tenantPlugin);
export const ChecklistTemplate = mongoose.model(
  'ChecklistTemplate',
  checklistTemplateSchema,
);

const checklistSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: CHECKLIST_KINDS, required: true },
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    // Onboarding: first day. Offboarding: last day.
    date: { type: Date, required: true },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    buddy: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    // Offboarding
    reason: {
      type: String,
      enum: ['resignation', 'termination', 'contract_end', 'retirement', 'other', null],
      default: null,
    },
    offer: { type: mongoose.Schema.Types.ObjectId, ref: 'Offer', default: null },
    items: [
      new mongoose.Schema(
        {
          ...templateItem,
          dueDate: { type: Date },
          done: { type: Boolean, default: false },
          doneAt: Date,
          doneBy: who,
          note: { type: String, trim: true, maxlength: 600 },
        },
        { _id: true },
      ),
    ],
    // Offboarding only; HR sees it
    exitInterview: {
      reasons: [{ type: String, trim: true, maxlength: 60 }],
      comments: { type: String, trim: true, maxlength: 4000 },
      wouldRecommend: { type: Boolean },
      wouldReturn: { type: Boolean },
      by: who,
      at: Date,
    },
    status: { type: String, enum: ['open', 'complete', 'cancelled'], default: 'open' },
    completedAt: Date,
    createdBy: who,
  },
  { timestamps: true },
);

checklistSchema.index({ staff: 1, kind: 1, status: 1 });
checklistSchema.plugin(tenantPlugin);

const Checklist = mongoose.model('Checklist', checklistSchema);
export default Checklist;
