import express from 'express';

import isStaff from '../middleware/isStaff.js';
import isTeamLead from '../middleware/isTeamLead.js';
import {
  assignTaskByTeamLead,
  getDepartmentMembers,
  getTeamAttendance,
  getTeamLeadDashboard,
  getTeamLeadTasks,
  updateTaskByTeamLead,
} from '../controllers/managerController.js';
import validate from '../middleware/validate.js';
import { createTaskSchema, updateTaskSchema } from '../validation/taskSchemas.js';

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
// Team notices: POST /api/announcements (team leads reach their department) [3.7]

export default router;
