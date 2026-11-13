import { z } from 'zod';

// One password rule for every place a password is set
export const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .refine(
    (v) => /[A-Za-z]/.test(v) && /\d/.test(v),
    'Use at least one letter and one number',
  );

export const loginSchema = z.object({
  email: z.string().trim().min(1),
  password: z.string().min(1),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordRule,
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, 'Invalid reset link'),
  newPassword: passwordRule,
});

// Two-step sign-in [Phase 4]: a 6-digit app code or a recovery code (XXXXX-XXXXX)
export const twoFactorCodeSchema = z.object({
  code: z.string().trim().min(6, 'Enter the code').max(20),
});

export const twoFactorResetSchema = z.object({});

export const twoFactorDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().trim().min(6).max(20),
});
