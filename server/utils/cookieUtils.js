export const getCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction, // Secure in prod (HTTPS)
    sameSite: isProduction ? 'none' : 'lax', // None for cross-site in prod
    maxAge: 24 * 60 * 60 * 1000, // Default 1 day
  };
};
