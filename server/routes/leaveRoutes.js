// routes/leaveRoutes.js
import express from 'express';
import {
  applyLeave,
  getMyLeaves,
  getAllLeaves,
  updateLeaveStatus,
} from '../controllers/leaveController.js';
import isStaff from '../middleware/isStaff.js';
import isAdmin from '../middleware/isAdmin.js';

const router = express.Router();

// Staff
router.post('/:id/apply', isStaff, applyLeave);
router.get('/my-leaves', isStaff, getMyLeaves);

// Admin/Manager
router.get('/all', isAdmin, getAllLeaves);
router.put('/:id/status', isAdmin, updateLeaveStatus);

export default router;
