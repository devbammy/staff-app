import express from 'express';
import {
  addReview,
  viewMyReviews,
  viewAllReviews,
} from '../controllers/performanceController.js';
import isAdmin from '../middleware/isAdmin.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { addReviewSchema } from '../validation/miscSchemas.js';

const router = express.Router();

// Admin routes
router.post('/add', isAdmin, validate(addReviewSchema), addReview);
router.get('/all', isAdmin, viewAllReviews);

// Staff routes
router.get('/my-reviews', isStaff, viewMyReviews);

export default router;
