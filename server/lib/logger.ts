import pino from 'pino';

/**
 * Structured JSON logs (one line per event), readable in Render's log viewer
 * and easy to ship to a log service later. Silent in tests.
 * Level: LOG_LEVEL env (default 'info').
 */
export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : process.env.LOG_LEVEL || 'info',
  base: { service: 'startech-staff-api' },
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      '*.password',
      '*.newPassword',
      '*.currentPassword',
      '*.token',
    ],
    censor: '[redacted]',
  },
});
