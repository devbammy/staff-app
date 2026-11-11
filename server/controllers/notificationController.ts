import type { RequestHandler } from 'express';
import type { PopulatedPerson } from '../types/common.js';
import Notification from '../models/Notification.js';
import Staff from '../models/Staff.js';
import mongoose from 'mongoose';

// Send notification to all staff
export const sendNotificationToAll: RequestHandler = async (req, res) => {
  try {
    const { title, message } = req.body;

    if (!req.admin) {
      return res
        .status(403)
        .json({ success: false, message: 'Admin access required' });
    }

    if (!title || !message) {
      return res
        .status(400)
        .json({ message: 'Title and message are required' });
    }

    // Active staff only [BUG-16]
    const staffList = await Staff.find(
      { role: { $ne: 'admin' }, status: { $ne: 'terminated' } },
      '_id',
    );
    const recipients = staffList.map((s) => s._id);

    const notification = await Notification.create({
      title,
      message,
      recipients,
      senderRole: 'Admin',
    });

    return res.status(201).json({
      success: true,
      message: 'Notification sent to all staff',
      data: notification,
    });
  } catch (error) {
    console.error('❌ Admin notification error:', error.message);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const getStaffNotifications: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;

    const notifications = await Notification.find({
      recipients: staffId,
    })
      .sort({ createdAt: -1 })
      .lean();

    const formatted = notifications.map((n) => ({
      ...n,
      isRead: n.readBy?.some(
        (readerId) => readerId.toString() === staffId.toString(),
      ),
    }));

    res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    console.error('❌ Fetch notifications error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const markAsRead: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const staffId = req.staff!.id;

    // Only recipients can mark a notification read; otherwise read rates can
    // exceed 100% [SEC-15]
    const result = await Notification.updateOne(
      { _id: id, recipients: staffId },
      { $addToSet: { readBy: staffId } },
    );

    if (result.matchedCount === 0) {
      return res
        .status(404)
        .json({ success: false, message: 'Notification not found' });
    }

    res.status(200).json({ success: true, message: 'Marked as read' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error marking notification as read' });
  }
};

// Get all notifications with who has read them
export const getAllNotificationsWithReaders: RequestHandler = async (req, res) => {
  try {
    const notifications = await Notification.find()
      .populate<{ readBy: PopulatedPerson[] }>({
        path: 'readBy',
        select: 'name department',
        populate: {
          path: 'department',
          select: 'name',
        },
      })
      .sort({ createdAt: -1 })
      .lean();

    const formatted = await Promise.all(
      notifications.map(async (n) => {
        let senderInfo: { role: string; name: string; department: string | null } = {
          role: n.senderRole,
          name: 'System Admin',
          department: null,
        };

        // ✅ Resolve sender ONLY if it is a valid ObjectId
        if (n.sender && mongoose.Types.ObjectId.isValid(n.sender)) {
          const sender = await Staff.findById(n.sender)
            .populate<{ department: { name?: string } | null }>('department', 'name')
            .select('name department')
            .lean();

          if (sender) {
            senderInfo = {
              role: n.senderRole,
              name: sender.name,
              department: sender.department?.name || null,
            };
          }
        }

        return {
          _id: n._id,
          title: n.title,
          message: n.message,

          sender: senderInfo,

          totalRecipients: n.recipients?.length || 0,
          totalRead: n.readBy?.length || 0,

          readers: n.readBy.map((staff) => ({
            _id: staff._id,
            name: staff.name,
            department: staff.department?.name || null,
          })),

          createdAt: n.createdAt,
        };
      }),
    );

    return res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    console.error('❌ Notification fetch error:', error.message);
    return res.status(500).json({ message: 'Error fetching notifications' });
  }
};

// delete a notification
export const deleteNotification: RequestHandler = async (req, res) => {
  try {
    const { id } = req.params;

    const notification = await Notification.findById(id);
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found',
      });
    }

    const isAdmin = Boolean(req.admin);
    const isSender =
      req.staff && notification.sender?.toString() === req.staff!.id.toString();

    if (!isAdmin && !isSender) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to delete this notification',
      });
    }

    await notification.deleteOne();

    res.status(200).json({
      success: true,
      message: 'Notification deleted successfully',
    });
  } catch (error) {
    console.error('❌ Delete notification error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
