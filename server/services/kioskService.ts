import crypto from 'node:crypto';
import Kiosk from '../models/Kiosk.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

/**
 * Reception kiosk QR codes [3.2][SEC-12]. A kiosk shows a code that changes
 * every STEP seconds; a phone that scans it within that time (plus one step
 * of grace) can clock in as "at the office". Codes are HMAC(JWT_SECRET,
 * kioskId + time step), so they can't be guessed or forged from the DB.
 */
export const STEP_SECONDS = 30;

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

const codeFor = (kioskId: string, step: number) =>
  crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`kiosk:${kioskId}:${step}`)
    .digest('base64url')
    .slice(0, 10);

const stepAt = (now: Date) => Math.floor(now.getTime() / 1000 / STEP_SECONDS);

/** New kiosk: returns the device token, shown once. */
export const createKiosk = async (name: string, by: { id: string; name: string }) => {
  const secret = crypto.randomBytes(24).toString('base64url');
  const kiosk = new Kiosk({ name, tokenHash: 'pending', createdBy: by });
  const token = `${kiosk._id}.${secret}`;
  kiosk.tokenHash = sha256(token);
  await kiosk.save();
  return { kiosk, token };
};

/** The kiosk a device token belongs to (active only). */
export const kioskFromToken = async (token: unknown) => {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const id = token.split('.')[0];
  const kiosk = await Kiosk.findOne({ _id: id, active: true }).select('+tokenHash');
  if (!kiosk) return null;
  const a = Buffer.from(kiosk.tokenHash);
  const b = Buffer.from(sha256(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? kiosk : null;
};

/** The code a kiosk shows now, and when it changes. */
export const currentCode = (kioskId: string, now = new Date()) => {
  const step = stepAt(now);
  return {
    code: `${kioskId}.${codeFor(kioskId, step)}`,
    expiresAt: new Date((step + 1) * STEP_SECONDS * 1000),
  };
};

/**
 * Check a scanned 'kioskId.code'. Accepts the current and previous step, so
 * a scan just before the code changes still works. Returns the kiosk.
 */
export const verifyKioskCode = async (value: unknown, now = new Date()) => {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}\.[A-Za-z0-9_-]{10}$/.test(value)) {
    throw new AppError('That kiosk code isn’t valid. Scan the code at reception again.');
  }
  const [id, code] = value.split('.');
  const step = stepAt(now);
  const matches = [step, step - 1].some((s) => {
    const expected = Buffer.from(codeFor(id, s));
    const given = Buffer.from(code);
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  });
  if (!matches) {
    throw new AppError('That kiosk code has expired. Scan the code at reception again.');
  }
  const kiosk = await Kiosk.findOne({ _id: id, active: true }).select('name');
  if (!kiosk) throw new AppError('This kiosk has been switched off. Ask HR.');
  return kiosk;
};
