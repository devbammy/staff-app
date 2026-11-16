import express from 'express';
import rateLimit from 'express-rate-limit';
import { verify, verifyPhoto } from '../controllers/idCardController.js';

/**
 * Public ID card check [ID cards]: the QR code on the back of a card opens
 * /verify/:token in the client, which reads this. No sign-in. Shows only
 * the photo, name, job title, department and whether the card is valid.
 * Rate limited per IP so codes can't be guessed in bulk.
 */
const router = express.Router();

const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many checks from here. Try again later.' },
});

router.get('/:token', verifyLimiter, verify);
router.get('/:token/photo', verifyLimiter, verifyPhoto);

export default router;
