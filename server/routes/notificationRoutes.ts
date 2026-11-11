import express from 'express';
import {
  sendNotificationToAll,
  getStaffNotifications,
  markAsRead,
  getAllNotificationsWithReaders,
  deleteNotification,
} from '../controllers/notificationController.js';
import { getDepartmentReadAnalytics } from '../controllers/notificationAnalyticsController.js';
import isAdmin from '../middleware/isAdmin.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { sendNotificationSchema } from '../validation/notificationSchemas.js';

const router = express.Router();

// Admin
router.post(
  '/send-notification',
  isAdmin,
  validate(sendNotificationSchema),
  sendNotificationToAll,
);
router.get('/report', isAdmin, getAllNotificationsWithReaders);
router.delete('/delete-notification/:id', isAdmin, deleteNotification);
router.get('/analytics/departments', isAdmin, getDepartmentReadAnalytics);

// Staff
router.get('/get-notification', isStaff, getStaffNotifications);
router.patch('/read-notification/:id', isStaff, markAsRead);

export default router;
