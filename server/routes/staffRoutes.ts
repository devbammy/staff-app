import express from 'express';
import isStaff from '../middleware/isStaff.js';
import { getStaffProfile, updateStaffProfile } from '../controllers/staffController.js';
import validate from '../middleware/validate.js';
import { updateProfileSchema } from '../validation/staffSchemas.js';

const router = express.Router();

router.get('/profile', isStaff, getStaffProfile);
router.put('/update-profile', isStaff, validate(updateProfileSchema), updateStaffProfile);

export default router;
