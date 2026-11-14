import pino from 'pino';

/** Fields never written to logs (exported for the test). */
export const LOG_REDACT = [
  'req.headers.cookie',
  'req.headers.authorization',
  // Session and two-step cookies set on sign-in [Phase 4: SEC-17]
  'res.headers["set-cookie"]',
  'req.headers["x-kiosk-token"]',
  // Identifiers and secrets, if an object carrying them is ever logged
  '*.secret',
  '*.pendingSecret',
  '*.recoveryCodes',
  '*.code',
  '*.accountNumber',
  '*.rsaPin',
  '*.taxId',
  '*.nhfNumber',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.token',
];

/**
 * Structured JSON logs (one line per event), readable in Render's log viewer
 * and easy to ship to a log service later. Silent in tests.
 * Level: LOG_LEVEL env (default 'info').
 */
export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : process.env.LOG_LEVEL || 'info',
  base: { service: 'startech-staff-api' },
  redact: {
    paths: LOG_REDACT,
    censor: '[redacted]',
  },
});
