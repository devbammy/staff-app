import { readFile } from 'node:fs/promises';
import { v2 as cloudinary } from 'cloudinary';

/**
 * Private file storage on Cloudinary for the document vault. Files are
 * uploaded as type 'authenticated' (no public URL) and read through
 * short-lived signed download links. Wrapped here so tests can mock it.
 */
export interface StoredFile {
  publicId: string;
  resourceType: string;
  format?: string;
  bytes?: number;
}

export const uploadPrivateFile = async (
  path: string,
  folder: string,
): Promise<StoredFile> => {
  const result = await cloudinary.uploader.upload(path, {
    folder,
    type: 'authenticated',
    resource_type: 'auto',
  });
  return {
    publicId: result.public_id,
    resourceType: result.resource_type,
    format: result.format,
    bytes: result.bytes,
  };
};

/**
 * The demo (scripts/demo.ts sets STORAGE_DRIVER=memory) keeps photos in
 * memory, so they can be tried without a Cloudinary account. Never set it
 * on a real server: photos would vanish on restart.
 */
const memory = new Map<string, Buffer>();
const inMemory = () =>
  process.env.STORAGE_DRIVER === 'memory' && process.env.NODE_ENV !== 'production';

/**
 * A private photo [ID cards]. Stored re-encoded as a JPEG of at most
 * 1200px: the incoming transformation drops hidden metadata such as the
 * location a phone records in its photos.
 */
export const uploadPrivateImage = async (
  path: string,
  folder: string,
): Promise<StoredFile> => {
  if (inMemory()) {
    const publicId = `${folder}/${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    memory.set(publicId, await readFile(path));
    return { publicId, resourceType: 'image', format: 'jpg' };
  }
  const result = await cloudinary.uploader.upload(path, {
    folder,
    type: 'authenticated',
    resource_type: 'image',
    format: 'jpg',
    transformation: [{ width: 1200, height: 1200, crop: 'limit', quality: 'auto:good' }],
  });
  return {
    publicId: result.public_id,
    resourceType: result.resource_type,
    format: result.format,
    bytes: result.bytes,
  };
};

/**
 * A square JPEG of a stored photo, `size` pixels wide, centred on the face.
 * Read by the server only (the signed link never reaches a browser).
 */
export const fetchImage = async (
  file: { publicId: string },
  size: number,
): Promise<Buffer> => {
  if (inMemory()) {
    const buf = memory.get(file.publicId);
    if (!buf) throw new Error('Image not found');
    return buf;
  }
  const url = cloudinary.url(file.publicId, {
    type: 'authenticated',
    resource_type: 'image',
    sign_url: true,
    secure: true,
    format: 'jpg',
    transformation: [
      { width: size, height: size, crop: 'fill', gravity: 'face', quality: 'auto:good' },
    ],
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Image fetch failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
};

/**
 * Permanently remove a stored file (retention clean-up) [Phase 4].
 * Resolves false instead of throwing, so one missing file never stops a run.
 */
export const deletePrivateFile = async (file: {
  publicId: string;
  resourceType: string;
}): Promise<boolean> => {
  if (inMemory() && memory.has(file.publicId)) return memory.delete(file.publicId);
  try {
    const result = await cloudinary.uploader.destroy(file.publicId, {
      resource_type: file.resourceType,
      type: 'authenticated',
      invalidate: true,
    });
    return result?.result === 'ok' || result?.result === 'not found';
  } catch {
    return false;
  }
};

/** A download link that stops working after `ttlSeconds`. */
export const signedDownloadUrl = (
  file: { publicId: string; resourceType: string; format?: string | null },
  ttlSeconds = 300,
): string =>
  cloudinary.utils.private_download_url(file.publicId, file.format ?? '', {
    resource_type: file.resourceType,
    type: 'authenticated',
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
    attachment: true,
  });
