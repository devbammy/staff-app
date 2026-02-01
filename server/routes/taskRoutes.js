import express from 'express';
import {
  assignTask,
  viewTasks,
  updateTask,
  deleteTask,
  viewMyTasks,
  updateTaskStatus,
} from '../controllers/taskController.js';
import isAdmin from '../middleware/isAdmin.js';
import isStaff from '../middleware/isStaff.js';
import isTeamLead from '../middleware/isTeamLead.js';

const router = express.Router();

// Admin routes
router.post('/assign', isAdmin, assignTask);
router.get('/all', isAdmin, viewTasks);
router.put('/:id', isAdmin, updateTask);
router.delete('/:id', isAdmin, deleteTask);

// Team Lead
router.post('/teamlead/assign', isStaff, isTeamLead, assignTask);
router.get('/teamlead/all', isStaff, isTeamLead, viewTasks);

// Staff routes
router.get('/my-tasks', isStaff, viewMyTasks);
router.put('/:id/update', isStaff, updateTaskStatus);

export default router;
