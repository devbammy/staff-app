import express from 'express';
import {
  adminLogin,
  deleteStaff,
  getAllStaff,
  getDepartmentRecommendations,
  getStaffById,
  registerStaff,
  updateStaff,
} from '../controllers/adminController.js';
import isAdmin from '../middleware/isAdmin.js';

const router = express.Router();

router.post('/login', adminLogin);
router.post('/create-staff', isAdmin, registerStaff);
router.get('/get-all-staff', isAdmin, getAllStaff);
router.get('/get-staff/:id', isAdmin, getStaffById);
router.put('/update-staff/:id', isAdmin, updateStaff);
router.delete('/delete-staff/:id', isAdmin, deleteStaff);

// recommendations
router.get('/recommendations', isAdmin, getDepartmentRecommendations);

export default router;
