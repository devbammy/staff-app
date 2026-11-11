import express from 'express';

import isStaff from '../middleware/isStaff.js';
import isTeamLead from '../middleware/isTeamLead.js';
import {
  assignTaskByTeamLead,
  deleteNotification,
  getDepartmentMembers,
  getTeamAttendance,
  getTeamLeadDashboard,
  getTeamLeadTasks,
  getTeamNotifications,
  sendTeamNotification,
  updateTaskByTeamLead,
} from '../controllers/managerController.js';
import validate from '../middleware/validate.js';
import { createTaskSchema, updateTaskSchema } from '../validation/taskSchemas.js';
import { sendNotificationSchema } from '../validation/notificationSchemas.js';

const router = express.Router();

router.post(
  '/assign-task',
  isStaff,
  isTeamLead,
  validate(createTaskSchema),
  assignTaskByTeamLead,
);
router.get('/all-tasks', isStaff, isTeamLead, getTeamLeadTasks);
router.put(
  '/update-task/:id',
  isStaff,
  isTeamLead,
  validate(updateTaskSchema),
  updateTaskByTeamLead,
);
router.get('/dashboard', isStaff, isTeamLead, getTeamLeadDashboard);
router.get('/my-team-members', isStaff, isTeamLead, getDepartmentMembers);
router.get('/team-attendance', isStaff, isTeamLead, getTeamAttendance);

router.post(
  '/post-notification',
  isStaff,
  isTeamLead,
  validate(sendNotificationSchema),
  sendTeamNotification,
);
router.get('/get-notifications', isStaff, isTeamLead, getTeamNotifications);
router.delete('/delete-notification/:id', isStaff, isTeamLead, deleteNotification);

export default router;
