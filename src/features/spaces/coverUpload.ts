import { requireSupabase } from '../../lib/supabase';

export const COVER_BUCKET = 'space-covers';
export const MAX_COVER_BYTES = 5 * 1024 * 1024;

export const COVER_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type CoverValidationResult =
  | { ok: true; extension: string }
  | { ok: false; message: string };

/** Client-side mirror of the `space-covers` bucket limits (≤5 MB, JPEG/PNG/WebP). */
export function validateCoverFile(file: {
  type: string;
  size: number;
}): CoverValidationResult {
  const extension = COVER_MIME_EXTENSIONS[file.type];
  if (!extension) {
    return { ok: false, message: 'Choose a JPG, PNG or WebP image.' };
  }
  if (file.size <= 0) {
    return { ok: false, message: 'That file looks empty. Pick another image.' };
  }
  if (file.size > MAX_COVER_BYTES) {
    return { ok: false, message: 'Cover images must be 5 MB or smaller.' };
  }
  return { ok: true, extension };
}

/** `<space_id>/<uuid>.<ext>` — matches the storage policy path convention. */
export function coverObjectPath(spaceId: string, extension: string): string {
  return `${spaceId}/${crypto.randomUUID()}.${extension}`;
}

/**
 * Uploads a cover image for an active space and returns its public URL.
 * RPC/storage errors are replaced with friendly codes so raw server text never leaks.
 */
export async function uploadSpaceCover(spaceId: string, file: File): Promise<string> {
  const validation = validateCoverFile(file);
  if (!validation.ok) throw new Error('invalid_cover_file');

  const client = requireSupabase();
  const path = coverObjectPath(spaceId, validation.extension);
  const { error } = await client.storage.from(COVER_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) {
    const status = String(
      (error as { statusCode?: string | number; status?: number }).statusCode ??
        (error as { status?: number }).status ??
        '',
    );
    if (status === '413') throw new Error('cover_too_large');
    if (status === '401' || status === '403') throw new Error('not_space_admin');
    throw new Error('cover_upload_failed');
  }
  const { data } = client.storage.from(COVER_BUCKET).getPublicUrl(path);
  if (!data.publicUrl || !/^https:\/\//.test(data.publicUrl)) {
    throw new Error('cover_upload_failed');
  }
  return data.publicUrl;
}
