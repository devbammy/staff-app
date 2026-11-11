import express from 'express';
import {
  createReport,
  getAllReports,
  getMyReports,
} from '../controllers/reportController.js';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import upload from '../config/multer.js';
import validate from '../middleware/validate.js';
import { createReportSchema } from '../validation/miscSchemas.js';

const router = express.Router();

router.post(
  '/create',
  isStaff,
  upload.single('file'),
  validate(createReportSchema),
  createReport,
);
router.get('/my-reports', isStaff, getMyReports);

// admin
router.get('/all', authorize('reports:read'), getAllReports);

export default router;
