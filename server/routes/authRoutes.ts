import express from 'express';
import {
  changePassword,
  forgotPassword,
  login,
  logout,
  me,
  resetPassword,
  twoFactorDisable,
  twoFactorEnable,
  twoFactorRecovery,
  twoFactorSetup,
  twoFactorStatus,
  verifyTwoFactor,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  twoFactorCodeSchema,
  twoFactorDisableSchema,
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

// Two-step sign-in [Phase 4]. /verify is the step after a correct password
// (no session yet: it reads the short challenge cookie)
router.post('/2fa/verify', validate(twoFactorCodeSchema), verifyTwoFactor);
router.get('/2fa', signedIn, twoFactorStatus);
router.post('/2fa/setup', signedIn, twoFactorSetup);
router.post('/2fa/enable', signedIn, validate(twoFactorCodeSchema), twoFactorEnable);
router.post('/2fa/disable', signedIn, validate(twoFactorDisableSchema), twoFactorDisable);
router.post(
  '/2fa/recovery-codes',
  signedIn,
  validate(twoFactorCodeSchema),
  twoFactorRecovery,
);

export default router;
