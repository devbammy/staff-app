import crypto from 'node:crypto';
import { AppError } from './errors.js';

/**
 * Field-level encryption for identifiers HR holds about people (bank account
 * number, RSA PIN, tax ID, NHF number). AES-256-GCM with FIELD_ENCRYPTION_KEY
 * (32 bytes as base64 or 64 hex characters).
 *
 * Stored as { enc: 'v1:<iv>:<tag>:<ciphertext>' (base64 parts), last4 } so
 * lists can show a masked value without decrypting.
 */
export interface EncryptedValue {
  enc: string;
  last4: string;
}

/** An encrypted value as read back from the database (last4 may be absent). */
export type StoredSecret = { enc: string; last4?: string | null };

const keyFromEnv = (): Buffer | null => {
  const raw = process.env.FIELD_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = /^[0-9a-f]{64}$/i.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error(
      'FIELD_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters)',
    );
  }
  return key;
};

const requireKey = (): Buffer => {
  const key = keyFromEnv();
  if (!key) {
    throw new AppError(
      'Sensitive fields can’t be saved yet: the server has no encryption key. Ask the administrator to set FIELD_ENCRYPTION_KEY.',
      503,
    );
  }
  return key;
};

export const isEncryptionConfigured = (): boolean => keyFromEnv() !== null;

export const encryptValue = (plain: string): EncryptedValue => {
  const key = requireKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    enc: [
      'v1',
      iv.toString('base64'),
      tag.toString('base64'),
      data.toString('base64'),
    ].join(':'),
    last4: plain.replace(/\s+/g, '').slice(-4),
  };
};

export const decryptValue = (value: StoredSecret | null | undefined): string | null => {
  if (!value?.enc) return null;
  const [version, iv, tag, data] = value.enc.split(':');
  if (version !== 'v1' || !iv || !tag || !data)
    throw new Error('Unknown ciphertext format');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    requireKey(),
    Buffer.from(iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
};

/** '•••• 1234', or null when nothing is stored. */
export const maskValue = (value: StoredSecret | null | undefined): string | null =>
  value?.last4 ? `•••• ${value.last4}` : null;
