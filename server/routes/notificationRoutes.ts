import express from 'express';
import {
  sendNotificationToAll,
  getStaffNotifications,
  markAsRead,
  getAllNotificationsWithReaders,
  deleteNotification,
} from '../controllers/notificationController.js';
import { getDepartmentReadAnalytics } from '../controllers/notificationAnalyticsController.js';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { sendNotificationSchema } from '../validation/notificationSchemas.js';

const router = express.Router();

// Admin
router.post(
  '/send-notification',
  authorize('announcements:manage'),
  validate(sendNotificationSchema),
  sendNotificationToAll,
);
router.get('/report', authorize('announcements:manage'), getAllNotificationsWithReaders);
router.delete(
  '/delete-notification/:id',
  authorize('announcements:manage'),
  deleteNotification,
);
router.get(
  '/analytics/departments',
  authorize('announcements:manage'),
  getDepartmentReadAnalytics,
);

// Staff
router.get('/get-notification', isStaff, getStaffNotifications);
router.patch('/read-notification/:id', isStaff, markAsRead);

export default router;
