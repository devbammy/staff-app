import Leave from '../models/Leave.js';

// Staff applies for leave
// Staff applies for leave
export const applyLeave = async (req, res) => {
  try {
    const { leaveType, startDate, endDate, reason } = req.body;

    // Identity comes from the authenticated session only, never the URL [SEC-03]
    const id = req.staff.id;

    const start = new Date(startDate);
    const end = new Date(endDate);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Valid start and end dates are required',
      });
    }

    if (start > end) {
      return res.status(400).json({
        success: false,
        message: 'Invalid date range',
      });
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
export const getMyLeaves = async (req, res) => {
  try {
    const leaves = await Leave.find({ staff: req.staff.id }).sort({
      createdAt: -1,
    });
    res.status(200).json({ success: true, leaves });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Admin/Manager views all leave requests
export const getAllLeaves = async (req, res) => {
  try {
    const leaves = await Leave.find().populate({
      path: 'staff',
      select: 'name email role department',
      populate: {
        path: 'department', // populate the department reference
        select: 'name',
      },
    });

    res.status(200).json({ success: true, leaves });
  } catch (error) {
    console.error('❌ Get all leaves error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Admin/Manager approves or rejects leave
export const updateLeaveStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: 'Invalid status' });
    }

    const leave = await Leave.findById(id);
    if (!leave)
      return res
        .status(404)
        .json({ success: false, message: 'Leave not found' });

    leave.status = status;
    leave.reviewedBy = req.admin?.id || null;
    await leave.save();

    res.status(200).json({ success: true, message: `Leave ${status}`, leave });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
