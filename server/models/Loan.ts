import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A staff loan or salary advance [3.4], repaid by monthly payroll
 * deductions from `startMonth`. Repayments are recorded when a run is
 * locked (once per run).
 */
const loanSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    kind: { type: String, enum: ['loan', 'advance'], required: true },
    description: { type: String, trim: true, maxlength: 200 },
    principal: { type: Number, required: true, min: 1 },
    monthlyInstalment: { type: Number, required: true, min: 1 },
    startMonth: { type: String, required: true }, // 'YYYY-MM'
    balance: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['active', 'repaid', 'cancelled'],
      default: 'active',
    },
    repayments: {
      type: [
        new mongoose.Schema(
          {
            run: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun' },
            month: String,
            amount: Number,
            at: Date,
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

loanSchema.plugin(tenantPlugin);

const Loan = mongoose.model('Loan', loanSchema);
export default Loan;
