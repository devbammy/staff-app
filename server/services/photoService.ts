import fs from 'node:fs/promises';
import type { Request } from 'express';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { deletePrivateFile, fetchImage, uploadPrivateImage } from '../lib/storage.js';
import { recordAudit } from './auditService.js';
import type { Id } from '../types/common.js';

/**
 * Profile photos [ID cards]. Stored privately; browsers read them through
 * GET /api/people/:id/photo (signed-in staff) and the card verify page.
 * A new photo raises `photo.version`, which marks the ID card as out of date.
 */
export const PHOTO_SIZES = { s: 128, m: 320, l: 800 } as const;
export type PhotoSize = keyof typeof PHOTO_SIZES;

const FOLDER = 'staff-photos';

const removeTemp = (file?: { path?: string }) =>
  file?.path ? fs.rm(file.path, { force: true }).catch(() => undefined) : undefined;

export const setPhoto = async (
  req: Request,
  staffId: Id,
  file: Express.Multer.File | undefined,
) => {
  try {
    if (!file) throw new AppError('Choose a photo to upload');
    const staff = await Staff.findById(staffId).select('name photo status anonymisedAt');
    if (!staff || staff.anonymisedAt) throw new AppError('Staff not found', 404);
    const stored = await uploadPrivateImage(file.path, FOLDER);
    const previous = staff.photo;
    const version = (previous?.version ?? 0) + 1;
    staff.photo = {
      publicId: stored.publicId,
      format: stored.format ?? 'jpg',
      version,
      updatedAt: new Date(),
    };
    await staff.save();
    if (previous?.publicId) {
      await deletePrivateFile({ publicId: previous.publicId, resourceType: 'image' });
    }
    forget(previous?.publicId);
    await recordAudit(req, {
      action: 'staff.photo.update',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      before: { photoVersion: previous?.version ?? null },
      after: { photoVersion: version },
    });
    return { photoVersion: version };
  } finally {
    await removeTemp(file);
  }
};

export const removePhoto = async (req: Request | null, staffId: Id) => {
  const staff = await Staff.findById(staffId).select('name photo');
  if (!staff) throw new AppError('Staff not found', 404);
  const previous = staff.photo;
  if (!previous) return { photoVersion: null };
  await Staff.updateOne({ _id: staff._id }, { $unset: { photo: 1 } });
  await deletePrivateFile({ publicId: previous.publicId, resourceType: 'image' });
  forget(previous.publicId);
  await recordAudit(req, {
    action: 'staff.photo.remove',
    entity: { type: 'Staff', id: staff._id, label: staff.name },
    before: { photoVersion: previous.version },
    after: { photoVersion: null },
  });
  return { photoVersion: null };
};

// Small in-memory cache: avatars are requested often and rarely change
const MAX_CACHE_BYTES = 24 * 1024 * 1024;
const cache = new Map<string, Buffer>();
let cachedBytes = 0;

const forget = (publicId: string | undefined) => {
  if (!publicId) return;
  for (const [key, buf] of cache) {
    if (key.startsWith(`${publicId}:`)) {
      cache.delete(key);
      cachedBytes -= buf.length;
    }
  }
};

/** The photo as a JPEG at one of PHOTO_SIZES. */
export const photoBytes = async (photo: { publicId: string }, size: PhotoSize) => {
  const key = `${photo.publicId}:${size}`;
  const hit = cache.get(key);
  if (hit) {
    // Most recently used goes to the end
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const buf = await fetchImage(photo, PHOTO_SIZES[size]);
  cache.set(key, buf);
  cachedBytes += buf.length;
  for (const [k, b] of cache) {
    if (cachedBytes <= MAX_CACHE_BYTES) break;
    cache.delete(k);
    cachedBytes -= b.length;
  }
  return buf;
};

/** For tests. */
export const clearPhotoCache = () => {
  cache.clear();
  cachedBytes = 0;
};
