import express from 'express';
import {
  changePassword,
  forgotPassword,
  login,
  logout,
  me,
  resetPassword,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from '../validation/authSchemas.js';

const router = express.Router();
// These endpoints must work while a password change is pending
const signedIn = authenticate({ allowPendingPasswordChange: true });

router.post('/login', validate(loginSchema), login);
router.post('/logout', logout);
router.get('/me', signedIn, me);
router.post('/change-password', signedIn, validate(changePasswordSchema), changePassword);
router.post('/forgot-password', validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);

export default router;
