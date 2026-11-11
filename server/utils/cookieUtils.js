const baseOptions = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction, // Secure in prod (HTTPS)
    sameSite: isProduction ? 'none' : 'lax', // None for cross-site in prod
    path: '/',
  };
};

export const getCookieOptions = () => ({
  ...baseOptions(),
  maxAge: 24 * 60 * 60 * 1000, // 1 day
});

// Browsers only clear a cookie when path/secure/sameSite match the ones it
// was set with [SEC-09]
export const getClearCookieOptions = () => baseOptions();
