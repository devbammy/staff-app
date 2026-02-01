import express from 'express';
import isStaff from '../middleware/isStaff.js';
import {
  getStaffProfile,
  staffLogin,
  staffLogout,
  updateStaffProfile,
} from '../controllers/staffController.js';

const router = express.Router();

router.post('/login', staffLogin);
router.get('/profile', isStaff, getStaffProfile);
router.put('/update-profile', isStaff, updateStaffProfile);
router.post('/logout', isStaff, staffLogout);

export default router;
