import express from 'express';
import isStaff from '../middleware/isStaff.js';
import {
  getStaffProfile,
  staffLogin,
  staffLogout,
  updateStaffProfile,
} from '../controllers/staffController.js';
import validate from '../middleware/validate.js';
import { updateProfileSchema } from '../validation/staffSchemas.js';

const router = express.Router();

router.post('/login', staffLogin);
router.get('/profile', isStaff, getStaffProfile);
router.put(
  '/update-profile',
  isStaff,
  validate(updateProfileSchema),
  updateStaffProfile,
);
router.post('/logout', isStaff, staffLogout);

export default router;
