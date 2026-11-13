import crypto from 'node:crypto';

/**
 * Time-based one-time passwords (RFC 6238, the codes authenticator apps
 * show) [Phase 4]. HMAC-SHA1, 6 digits, 30-second steps: what Google
 * Authenticator, Microsoft Authenticator, 1Password and Authy expect.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;

export const base32Encode = (buf: Buffer) => {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
};

export const base32Decode = (input: string) => {
  const clean = input.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};

/** A new 160-bit secret, base32 (what the app is given). */
export const newSecret = () => base32Encode(crypto.randomBytes(20));

export const stepOf = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/** The code for one time step. */
export const codeAt = (secretBase32: string, step: number, digits = 6) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto
    .createHmac('sha1', base32Decode(secretBase32))
    .update(counter)
    .digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
};

/**
 * Check a code against the current step and one either side (clock drift).
 * Returns the matching step, or null. Steps at or before `lastUsedStep` are
 * refused so a code can't be used twice.
 */
export const verifyCode = (
  secretBase32: string,
  code: string,
  { lastUsedStep = -1, now = Date.now(), window = 1 } = {},
) => {
  const clean = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  const current = stepOf(now);
  for (let delta = -window; delta <= window; delta++) {
    const step = current + delta;
    if (step <= lastUsedStep) continue;
    const expected = codeAt(secretBase32, step);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) return step;
  }
  return null;
};

/** The otpauth:// URI an authenticator app reads from the QR code. */
export const otpauthUri = (
  secretBase32: string,
  account: string,
  issuer = 'StarTech Staff',
) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
