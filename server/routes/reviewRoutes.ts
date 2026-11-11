import express from 'express';
import {
  addReview,
  viewMyReviews,
  viewAllReviews,
} from '../controllers/performanceController.js';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { addReviewSchema } from '../validation/miscSchemas.js';

const router = express.Router();

// Admin routes
router.post('/add', authorize('reviews:manage'), validate(addReviewSchema), addReview);
router.get('/all', authorize('reviews:manage'), viewAllReviews);

// Staff routes
router.get('/my-reviews', isStaff, viewMyReviews);

export default router;
