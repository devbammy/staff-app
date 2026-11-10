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
router.post('/apply', isStaff, applyLeave);
// Deprecated alias kept so older clients keep working during rollout.
// The :id param is ignored; the staff ID always comes from the session. [SEC-03]
router.post('/:id/apply', isStaff, applyLeave);
router.get('/my-leaves', isStaff, getMyLeaves);

// Admin/Manager
router.get('/all', isAdmin, getAllLeaves);
router.put('/:id/status', isAdmin, updateLeaveStatus);

export default router;
