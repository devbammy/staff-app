import express from 'express';
import {
  assignTask,
  viewTasks,
  updateTask,
  deleteTask,
  viewMyTasks,
  updateTaskStatus,
} from '../controllers/taskController.js';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import {
  createTaskSchema,
  staffTaskUpdateSchema,
  updateTaskSchema,
} from '../validation/taskSchemas.js';

const router = express.Router();

// Staff routes (declared before '/:id' so they aren't captured by it)
router.get('/my-tasks', isStaff, viewMyTasks);
router.put('/:id/update', isStaff, validate(staffTaskUpdateSchema), updateTaskStatus);

// Admin routes
router.post('/assign', authorize('tasks:manage'), validate(createTaskSchema), assignTask);
router.get('/all', authorize('tasks:manage'), viewTasks);
router.put('/:id', authorize('tasks:manage'), validate(updateTaskSchema), updateTask);
router.delete('/:id', authorize('tasks:manage'), deleteTask);

// Team leads use /api/manager/* (the old /tasks/teamlead/* routes always
// returned 403 and were removed) [BUG-08]

export default router;
