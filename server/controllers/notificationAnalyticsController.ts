import type { RequestHandler } from 'express';
import Notification from '../models/Notification.js';
import Department from '../models/Department.js';

export const getDepartmentReadAnalytics: RequestHandler = async (req, res) => {
  try {
    const departments = await Department.find().populate('members', '_id name');

    const analytics = [];

    for (const dept of departments) {
      const notifications = await Notification.find({
        recipients: { $in: dept.members.map((m) => m._id) },
      });

      let totalRecipients = 0;
      let totalReads = 0;

      notifications.forEach((n) => {
        totalRecipients += n.recipients.length;
        totalReads += n.readBy.length;
      });

      analytics.push({
        departmentId: dept._id,
        departmentName: dept.name,
        totalNotifications: notifications.length,
        readRate:
          totalRecipients === 0
            ? 0
            : Math.round((totalReads / totalRecipients) * 100),
      });
    }

    res.status(200).json({
      success: true,
      data: analytics,
    });
  } catch (error) {
    console.error('❌ Notification analytics error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
