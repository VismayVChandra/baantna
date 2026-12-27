import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, LoaderCircle, Trash2, Upload } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { friendlyError } from '../../../lib/errors';
import { uploadSpaceCover, validateCoverFile } from '../coverUpload';

export interface CoverUploaderProps {
  inputId: string;
  /** Present on edit screens: selecting a file uploads immediately. */
  spaceId?: string | null;
  value: string;
  onChange: (url: string) => void;
  /** Create mode defers upload until the space exists. */
  pendingFile?: File | null;
  onPendingFileChange?: (file: File | null) => void;
  disabled?: boolean;
  error?: string;
}

/**
 * Cover image picker with local preview, client-side type/size checks and upload spinner.
 * In edit mode a chosen file uploads straight away and emits the public URL; in create
 * mode the file is held locally until the space id exists.
 */
export function CoverUploader({
  inputId,
  spaceId,
  value,
  onChange,
  pendingFile = null,
  onPendingFileChange,
  disabled = false,
  error,
}: CoverUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const preview = localPreview ?? (value.trim() || null);
  const shownError = localError ?? error ?? null;

  useEffect(() => {
    return () => {
      if (localPreview?.startsWith('blob:')) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  const clearPreview = () => {
    if (localPreview?.startsWith('blob:')) URL.revokeObjectURL(localPreview);
    setLocalPreview(null);
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;
    setLocalError(null);

    const validation = validateCoverFile(file);
    if (!validation.ok) {
      setLocalError(validation.message);
      return;
    }

    if (!spaceId) {
      clearPreview();
      setLocalPreview(URL.createObjectURL(file));
      onPendingFileChange?.(file);
      return;
    }

    setUploading(true);
    try {
      const url = await uploadSpaceCover(spaceId, file);
      clearPreview();
      onChange(url);
    } catch (err) {
      setLocalError(friendlyError(err));
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = () => {
    clearPreview();
    setLocalError(null);
    if (pendingFile) onPendingFileChange?.(null);
    if (value) onChange('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const busy = disabled || uploading;

  return (
    <Field
      id={inputId}
      label="Cover image"
      optional
      error={shownError ?? undefined}
      hint="JPG, PNG or WebP up to 5 MB."
    >
      {(aria) => (
        <div className="space-y-2.5">
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={(event) => void handleFile(event)}
            aria-describedby={aria['aria-describedby']}
            aria-invalid={aria['aria-invalid']}
          />
          {preview ? (
            <div className="overflow-hidden rounded-md border border-border bg-surface-2">
              <img
                src={preview}
                alt="Cover preview"
                className="h-36 w-full object-cover sm:h-44"
                loading="lazy"
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-3 py-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => inputRef.current?.click()}
                >
                  {uploading ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4" aria-hidden="true" />
                  )}
                  {uploading ? 'Uploading…' : 'Change cover'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  className="text-danger-ink hover:bg-danger-soft"
                  onClick={handleRemove}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Remove
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="flex min-h-24 w-full items-center justify-center gap-2.5 rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-5 text-sm font-medium text-ink-muted transition-colors hover:border-primary-strong/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60"
            >
              {uploading ? (
                <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <ImagePlus className="h-5 w-5" aria-hidden="true" />
              )}
              <span>{uploading ? 'Uploading cover…' : 'Upload a cover image'}</span>
            </button>
          )}
        </div>
      )}
    </Field>
  );
}
