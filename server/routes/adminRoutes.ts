import express from 'express';
import {
  adminLogin,
  adminLogout,
  deleteStaff,
  getAllStaff,
  getDepartmentRecommendations,
  getStaffById,
  reactivateStaff,
  registerStaff,
  updateStaff,
} from '../controllers/adminController.js';
import isAdmin from '../middleware/isAdmin.js';
import validate from '../middleware/validate.js';
import {
  createStaffSchema,
  updateStaffSchema,
} from '../validation/staffSchemas.js';

const router = express.Router();

router.post('/login', adminLogin);
router.post('/logout', adminLogout);
router.post('/create-staff', isAdmin, validate(createStaffSchema), registerStaff);
router.get('/get-all-staff', isAdmin, getAllStaff);
router.get('/get-staff/:id', isAdmin, getStaffById);
router.put(
  '/update-staff/:id',
  isAdmin,
  validate(updateStaffSchema),
  updateStaff,
);
// Deactivates (soft delete) [BUG-16]
router.delete('/delete-staff/:id', isAdmin, deleteStaff);
router.patch('/reactivate-staff/:id', isAdmin, reactivateStaff);

// recommendations
router.get('/recommendations', isAdmin, getDepartmentRecommendations);

export default router;
