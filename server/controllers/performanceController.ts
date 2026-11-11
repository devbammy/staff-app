import type { RequestHandler } from 'express';
import PerformanceReview from '../models/PerformanceReview.js';
import Staff from '../models/Staff.js';
import { recordAudit } from '../services/auditService.js';

// ✅ Admin: Add review for a staff
export const addReview: RequestHandler = async (req, res) => {
  try {
    const { staffId, rating, comments, period } = req.body;

    // 1. Validation: Basic range check
    if (rating < 1 || rating > 5) {
      return res
        .status(400)
        .json({ success: false, message: 'Rating must be between 1 and 5' });
    }

    const staff = await Staff.findById(staffId);
    if (!staff)
      return res.status(404).json({ success: false, message: 'Staff not found' });

    // 2. Prevent duplicate reviews for the same staff in the same period
    const existingReview = await PerformanceReview.findOne({
      staff: staffId,
      period,
    });
    if (existingReview) {
      return res.status(400).json({
        success: false,
        message: `A review for ${period} already exists for this staff member.`,
      });
    }

    // 3. Identification: Use whatever the middleware provides
    // If your middleware attaches to req.staff, use that.
    const reviewerName = req.admin?.email || req.staff?.name || 'Admin';

    const review = await PerformanceReview.create({
      staff: staffId,
      reviewer: reviewerName,
      rating,
      comments,
      period,
    });
    await recordAudit(req, {
      action: 'review.create',
      entity: {
        type: 'PerformanceReview',
        id: review._id,
        label: staff.name + ' ' + period,
      },
      after: { staff: staffId, rating, period },
    });

    return res
      .status(201)
      .json({ success: true, message: 'Review added successfully', review });
  } catch (error) {
    console.error('❌ Add review error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Staff: View own reviews
export const viewMyReviews: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;

    const reviews = await PerformanceReview.find({ staff: staffId })
      .populate({
        path: 'staff',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: reviews.length,
      reviews,
    });
  } catch (error) {
    console.error('❌ View my reviews error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Admin: View all reviews (filter by staff or period)
export const viewAllReviews: RequestHandler = async (req, res) => {
  try {
    const { staffId, period } = req.query;

    const filter: Record<string, unknown> = {};
    if (staffId) filter.staff = staffId;
    if (period) filter.period = period;

    const reviews = await PerformanceReview.find(filter)
      .populate({
        path: 'staff',
        select: 'name email department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: reviews.length,
      reviews,
    });
  } catch (error) {
    console.error('❌ View all reviews error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};
