import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireSupabase: vi.fn(),
  from: vi.fn(),
  upload: vi.fn(),
  getPublicUrl: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({
  requireSupabase: mocks.requireSupabase,
}));

import {
  COVER_BUCKET,
  COVER_MIME_EXTENSIONS,
  MAX_COVER_BYTES,
  coverObjectPath,
  uploadSpaceCover,
  validateCoverFile,
} from './coverUpload';

function fakeFile(type: string, size: number): File {
  return { name: 'cover', type, size } as File;
}

beforeEach(() => {
  mocks.requireSupabase.mockReset();
  mocks.from.mockReset();
  mocks.upload.mockReset();
  mocks.getPublicUrl.mockReset();
  mocks.requireSupabase.mockReturnValue({ storage: { from: mocks.from } });
  mocks.from.mockReturnValue({ upload: mocks.upload, getPublicUrl: mocks.getPublicUrl });
});

describe('validateCoverFile', () => {
  it('accepts JPEG, PNG and WebP up to 5 MB and maps the path extension', () => {
    expect(validateCoverFile(fakeFile('image/jpeg', 1024))).toEqual({
      ok: true,
      extension: 'jpg',
    });
    expect(validateCoverFile(fakeFile('image/png', 1024))).toEqual({
      ok: true,
      extension: 'png',
    });
    expect(validateCoverFile(fakeFile('image/webp', MAX_COVER_BYTES))).toEqual({
      ok: true,
      extension: 'webp',
    });
    expect(COVER_MIME_EXTENSIONS).toEqual({
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    });
  });

  it('rejects unsupported formats, empty files and oversized images with friendly copy', () => {
    expect(validateCoverFile(fakeFile('image/svg+xml', 100))).toEqual({
      ok: false,
      message: 'Choose a JPG, PNG or WebP image.',
    });
    expect(validateCoverFile(fakeFile('', 100)).ok).toBe(false);
    expect(validateCoverFile(fakeFile('image/png', 0))).toEqual({
      ok: false,
      message: 'That file looks empty. Pick another image.',
    });
    expect(validateCoverFile(fakeFile('image/jpeg', MAX_COVER_BYTES + 1))).toEqual({
      ok: false,
      message: 'Cover images must be 5 MB or smaller.',
    });
  });
});

describe('coverObjectPath', () => {
  it('builds <space_id>/<uuid>.<ext> and never reuses a name', () => {
    const first = coverObjectPath('space-123', 'jpg');
    const second = coverObjectPath('space-123', 'jpg');
    const pattern = /^space-123\/[0-9a-f-]{36}\.jpg$/;
    expect(first).toMatch(pattern);
    expect(second).toMatch(pattern);
    expect(first).not.toBe(second);
    expect(coverObjectPath('space-123', 'webp').endsWith('.webp')).toBe(true);
  });
});

describe('uploadSpaceCover', () => {
  it('uploads to the public bucket and returns its HTTPS public URL', async () => {
    const file = fakeFile('image/webp', 2048);
    mocks.upload.mockResolvedValue({ error: null });
    mocks.getPublicUrl.mockReturnValue({
      data: { publicUrl: 'https://project.supabase.co/storage/v1/object/public/space-covers/x.webp' },
    });

    const url = await uploadSpaceCover('space-123', file);

    expect(url).toBe(
      'https://project.supabase.co/storage/v1/object/public/space-covers/x.webp',
    );
    expect(mocks.requireSupabase).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith(COVER_BUCKET);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    const [objectPath, uploadedFile, options] = mocks.upload.mock.calls[0]!;
    expect(objectPath).toMatch(/^space-123\/[0-9a-f-]{36}\.webp$/);
    expect(uploadedFile).toBe(file);
    expect(options).toEqual({ contentType: 'image/webp', upsert: false });
    expect(mocks.getPublicUrl).toHaveBeenCalledWith(objectPath);
  });

  it('rejects invalid files before touching Supabase', async () => {
    await expect(uploadSpaceCover('space-123', fakeFile('image/svg+xml', 100))).rejects.toThrow(
      'invalid_cover_file',
    );
    await expect(uploadSpaceCover('space-123', fakeFile('image/png', MAX_COVER_BYTES + 1))).rejects.toThrow(
      'invalid_cover_file',
    );
    expect(mocks.requireSupabase).not.toHaveBeenCalled();
  });

  it('maps storage failures to friendly error codes without leaking raw messages', async () => {
    const file = fakeFile('image/png', 1024);
    mocks.upload.mockResolvedValueOnce({ error: { statusCode: '413', message: 'raw payload too large' } });
    await expect(uploadSpaceCover('space-123', file)).rejects.toThrow(/^cover_too_large$/);

    mocks.upload.mockResolvedValueOnce({ error: { statusCode: 403, message: 'raw rls denial' } });
    await expect(uploadSpaceCover('space-123', file)).rejects.toThrow(/^not_space_admin$/);

    mocks.upload.mockResolvedValueOnce({ error: { message: 'raw network failure' } });
    await expect(uploadSpaceCover('space-123', file)).rejects.toThrow(/^cover_upload_failed$/);
  });

  it('requires an HTTPS public URL from storage', async () => {
    const file = fakeFile('image/jpeg', 1024);
    mocks.upload.mockResolvedValue({ error: null });
    mocks.getPublicUrl.mockReturnValueOnce({ data: { publicUrl: 'http://insecure.example/x.jpg' } });
    await expect(uploadSpaceCover('space-123', file)).rejects.toThrow(/^cover_upload_failed$/);

    mocks.getPublicUrl.mockReturnValueOnce({ data: { publicUrl: '' } });
    await expect(uploadSpaceCover('space-123', file)).rejects.toThrow(/^cover_upload_failed$/);
  });
});
