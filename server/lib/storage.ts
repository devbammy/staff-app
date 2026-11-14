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
 * Permanently remove a stored file (retention clean-up) [Phase 4].
 * Resolves false instead of throwing, so one missing file never stops a run.
 */
export const deletePrivateFile = async (file: {
  publicId: string;
  resourceType: string;
}): Promise<boolean> => {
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
