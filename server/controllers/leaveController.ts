import type { RequestHandler } from 'express';
import Leave from '../models/Leave.js';
import { getSettings } from '../services/settingsService.js';
import { addDays, workDateOf } from '../lib/time.js';
import { reconcileApprovedLeave } from '../services/leaveService.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from '../services/auditService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Staff applies for leave. Body validated by applyLeaveSchema; dates are
// Lagos work dates (UTC midnight). [BUG-13]
export const applyLeave: RequestHandler = async (req, res) => {
  try {
    const { leaveType, startDate: start, endDate: end, reason } = req.body;

    // Identity comes from the authenticated session only, never the URL [SEC-03]
    const id = req.staff!.id;
    const LEAVE_POLICY = (await getSettings()).leave;

    if (start > end) {
      return res
        .status(400)
        .json({ success: false, message: 'End date must be on or after start date' });
    }

    const days = Math.round((end - start) / DAY_MS) + 1;
    if (days > LEAVE_POLICY.maxRequestDays) {
      return res.status(400).json({
        success: false,
        message: `A single request can be at most ${LEAVE_POLICY.maxRequestDays} days`,
      });
    }

    // No backdating, except types that are often filed after the fact
    const today = workDateOf(new Date());
    if (start < today) {
      const canBackdate = LEAVE_POLICY.backdatableTypes.includes(leaveType);
      const earliest = addDays(today, -LEAVE_POLICY.maxBackdateDays);
      if (!canBackdate) {
        return res.status(400).json({
          success: false,
          message: 'Leave must start today or later',
        });
      }
      if (start < earliest) {
        return res.status(400).json({
          success: false,
          message: `${leaveType} can be backdated by at most ${LEAVE_POLICY.maxBackdateDays} days`,
        });
      }
    }

    const overlapping = await Leave.findOne({
      staff: id,
      status: { $ne: 'rejected' },
      startDate: { $lte: end },
      endDate: { $gte: start },
    });

    if (overlapping) {
      return res.status(400).json({
        success: false,
        message: 'You already have a leave request covering these dates',
      });
    }

    const leave = await Leave.create({
      staff: id,
      leaveType,
      startDate: start,
      endDate: end,
      reason,
      status: 'pending',
    });

    res.status(201).json({
      success: true,
      message: 'Application submitted',
      leave,
    });
  } catch (error) {
    console.error('❌ Apply leave error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Staff views their leave requests
export const getMyLeaves: RequestHandler = async (req, res) => {
  try {
    const leaves = await Leave.find({ staff: req.staff!.id }).sort({
      createdAt: -1,
    });
    res.status(200).json({ success: true, leaves });
  } catch (error) {
    console.error('❌ Get my leaves error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Admin views all leave requests
export const getAllLeaves: RequestHandler = async (req, res) => {
  try {
    // Optional: ?status=pending|approved|rejected, ?page=&limit=
    const filter: Record<string, unknown> = {};
    const { status } = req.query;
    if (
      typeof status === 'string' &&
      ['pending', 'approved', 'rejected'].includes(status)
    ) {
      filter.status = status;
    }
    const pagination = optionalPagination(req.query as Record<string, unknown>);
    const { items: leaves, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Leave.find(filter)
            .sort({ createdAt: -1 })
            .populate({
              path: 'staff',
              select: 'name email role department',
              populate: { path: 'department', select: 'name' },
            }),
          pagination,
        ),
      () => Leave.countDocuments(filter),
    );

    res.status(200).json({ success: true, leaves, ...(meta && { meta }) });
  } catch (error) {
    console.error('❌ Get all leaves error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Admin approves or rejects a *pending* leave (body: leaveStatusSchema).
// Decisions are final so attendance/deduction changes can't flip-flop.
export const updateLeaveStatus: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    // The decision, attendance changes and penalty reversals commit together
    // (or not at all). Re-reading inside the transaction also makes two
    // simultaneous approvals safe: the loser sees it's no longer pending. [D2]
    const leave = await withTransaction(async (session) => {
      const doc = await Leave.findById(id).session(session);
      if (!doc) throw new AppError('Leave not found', 404);
      if (doc.status !== 'pending') {
        throw new AppError(`This request was already ${doc.status}`);
      }

      doc.status = status;
      // Record who decided [BUG-12]
      doc.reviewedByEmail = req.admin?.email || null;
      doc.reviewedAt = new Date();

      // Undo absences/penalties already recorded for past leave days [BUG-12]
      if (status === 'approved') {
        doc.reconciliation = await reconcileApprovedLeave(doc, new Date(), session);
      }

      await doc.save({ session });
      await recordAudit(
        req,
        {
          action: 'leave.' + status,
          entity: { type: 'Leave', id: doc._id, label: doc.leaveType },
          before: { status: 'pending' },
          after: { status },
          meta: { staff: String(doc.staff), reconciliation: doc.reconciliation },
        },
        { session },
      );
      return doc;
    });

    let message = `Leave ${status}`;
    const r = leave.reconciliation;
    if (r?.daysConvertedToLeave || r?.deductionsReversed) {
      message += `. ${r.daysConvertedToLeave} absent day(s) changed to leave and ₦${r.amountReversed.toLocaleString()} in absence penalties reversed.`;
    }
    if (r?.lockedMonths?.length) {
      message += ` Payroll for ${r.lockedMonths.join(', ')} was already generated, so those days were not changed; adjust them manually.`;
    }

    res.status(200).json({ success: true, message, leave });
  } catch (error) {
    respondWithError(res, error, 'Update leave status');
  }
};
