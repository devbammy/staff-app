import express from 'express';
import rateLimit from 'express-rate-limit';
import validate from '../middleware/validate.js';
import { documentUpload } from '../config/multer.js';
import { careerApply, careerJob, careers } from '../controllers/recruitmentController.js';
import { publicApplySchema } from '../validation/recruitmentSchemas.js';

/**
 * Public careers page [3.6]: no sign-in. Only open jobs marked public are
 * listed. Applying is rate limited per IP (it accepts a CV upload) and has
 * a honeypot field for bots.
 */
const router = express.Router();

const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.APPLY_RATE_LIMIT) || 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many applications from here. Try again in an hour.',
  },
});

router.get('/', careers);
router.get('/:slug', careerJob);
router.post(
  '/:slug/apply',
  applyLimiter,
  documentUpload.single('cv'),
  validate(publicApplySchema),
  careerApply,
);

export default router;
