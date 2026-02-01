import express from 'express';

import isStaff from '../middleware/isStaff.js';
import isTeamLead from '../middleware/isTeamLead.js';
import {
  assignTaskByTeamLead,
  deleteNotification,
  getDepartmentMembers,
  getTeamLeadDashboard,
  getTeamLeadTasks,
  getTeamNotifications,
  sendTeamNotification,
  updateTaskByTeamLead,
} from '../controllers/managerController.js';

const router = express.Router();

router.post('/assign-task', isStaff, isTeamLead, assignTaskByTeamLead);
router.get('/all-tasks', isStaff, isTeamLead, getTeamLeadTasks);
router.put('/update-task/:id', isStaff, isTeamLead, updateTaskByTeamLead);
router.get('/dashboard', isStaff, isTeamLead, getTeamLeadDashboard);
router.get('/my-team-members', isStaff, isTeamLead, getDepartmentMembers);

router.post('/post-notification', isStaff, isTeamLead, sendTeamNotification);
router.get('/get-notifications', isStaff, isTeamLead, getTeamNotifications);
router.delete(
  '/delete-notification/:id',
  isStaff,
  isTeamLead,
  deleteNotification,
);

export default router;
