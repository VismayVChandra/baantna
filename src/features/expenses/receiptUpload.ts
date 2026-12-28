import { requireSupabase } from '../../lib/supabase';

export const RECEIPT_BUCKET = 'expense-receipts';
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const MAX_RECEIPT_DIMENSION = 1600;

export const RECEIPT_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type ReceiptValidationResult =
  | { ok: true; extension: string }
  | { ok: false; message: string };

/**
 * Validate the selected file's type before resizing. Oversized camera photos are
 * allowed through here because they are downscaled before the bucket sees them.
 */
export function validateReceiptSelection(file: {
  type: string;
  size: number;
}): ReceiptValidationResult {
  const extension = RECEIPT_MIME_EXTENSIONS[file.type];
  if (!extension) return { ok: false, message: 'Choose a JPG, PNG or WebP receipt image.' };
  if (file.size <= 0) return { ok: false, message: 'That file looks empty. Pick another image.' };
  return { ok: true, extension };
}

/** Client-side mirror of the `expense-receipts` bucket limits (≤5 MB, JPEG/PNG/WebP). */
export function validateReceiptFile(file: { type: string; size: number }): ReceiptValidationResult {
  const selection = validateReceiptSelection(file);
  if (!selection.ok) return selection;
  if (file.size > MAX_RECEIPT_BYTES) {
    return { ok: false, message: 'Receipt images must be smaller than 5 MB after resizing.' };
  }
  return selection;
}

/** `<space_id>/<uuid>.<ext>` — matches the storage policy path convention. */
export function receiptObjectPath(spaceId: string, extension: string): string {
  return `${spaceId}/${crypto.randomUUID()}.${extension}`;
}

/**
 * Downscale a receipt photo in the browser so phone camera uploads stay small.
 * Falls back to the original file when the canvas API is unavailable.
 */
export async function resizeReceiptImage(file: File): Promise<File> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_RECEIPT_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/jpeg', 0.82);
    });
    if (!blob) return file;
    return new File([blob], 'receipt.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

/**
 * Validates, resizes and uploads a receipt image into the private bucket.
 * Returns the storage path (not a URL — the UI signs it on demand).
 */
export async function uploadExpenseReceipt(spaceId: string, file: File): Promise<string> {
  const initial = validateReceiptSelection({ type: file.type, size: file.size });
  // Camera photos can exceed 5 MB before resizing, so only reject wrong types early.
  if (!initial.ok) throw new Error('invalid_receipt_file');

  const resized = await resizeReceiptImage(file);
  const validation = validateReceiptFile({ type: resized.type, size: resized.size });
  if (!validation.ok) {
    throw new Error(validation.message.startsWith('Choose') ? 'invalid_receipt_file' : 'receipt_too_large');
  }

  const client = requireSupabase();
  const path = receiptObjectPath(spaceId, validation.extension);
  const { error } = await client.storage.from(RECEIPT_BUCKET).upload(path, resized, {
    contentType: resized.type,
    upsert: false,
  });
  if (error) {
    const status = String(
      (error as { statusCode?: string | number; status?: number }).statusCode ??
        (error as { status?: number }).status ??
        '',
    );
    if (status === '413') throw new Error('receipt_too_large');
    if (status === '401' || status === '403') throw new Error('not_space_member');
    throw new Error('receipt_upload_failed');
  }
  return path;
}

export interface ReceiptSubmissionInput {
  file: File | null;
  remove: boolean;
}

/**
 * Upload (or clear) a receipt after the expense exists and store its path via RPC.
 * Returns null when there is nothing to change.
 */
export async function saveExpenseReceipt(input: {
  spaceId: string;
  expenseId: string;
  expectedVersion: number;
  receipt: ReceiptSubmissionInput;
}): Promise<{ version: number; receipt_path: string | null } | null> {
  let receiptPath: string | null;
  if (input.receipt.file) {
    receiptPath = await uploadExpenseReceipt(input.spaceId, input.receipt.file);
  } else if (input.receipt.remove) {
    receiptPath = null;
  } else {
    return null;
  }
  const client = requireSupabase();
  const { data, error } = await client.rpc('set_expense_receipt', {
    p_expense_id: input.expenseId,
    p_receipt_path: receiptPath,
    p_expected_version: input.expectedVersion,
  });
  if (error) throw error;
  return data as { version: number; receipt_path: string | null };
}

/** Create a short-lived signed URL for a stored receipt path. */
export async function createReceiptSignedUrl(path: string, expiresIn = 3600): Promise<string | null> {
  const client = requireSupabase();
  const { data, error } = await client.storage.from(RECEIPT_BUCKET).createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
