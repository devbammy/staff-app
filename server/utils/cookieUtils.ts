import type { CookieOptions } from 'express';
import { env } from '../config/env.js';

const baseOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.isProduction, // Secure in prod (HTTPS)
  sameSite: env.isProduction ? 'none' : 'lax', // None for cross-site in prod
  path: '/',
});

export const getCookieOptions = (): CookieOptions => ({
  ...baseOptions(),
  maxAge: 24 * 60 * 60 * 1000, // 1 day
});

// Browsers only clear a cookie when path/secure/sameSite match the ones it
// was set with [SEC-09]
export const getClearCookieOptions = (): CookieOptions => baseOptions();
