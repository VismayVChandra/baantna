import { useQuery } from '@tanstack/react-query';
import { ExternalLink, ImageOff, Receipt } from 'lucide-react';
import { Skeleton } from '../../../components/ui/Skeleton';
import { expenseKeys } from '../queries';
import { createReceiptSignedUrl } from '../receiptUpload';

export interface ReceiptViewProps {
  receiptPath: string | null;
  /** Legacy public receipt URL (pre-private-bucket rows). */
  receiptUrl: string | null;
}

/** Renders a stored private receipt via a short-lived signed URL, or a legacy URL. */
export function ReceiptView({ receiptPath, receiptUrl }: ReceiptViewProps) {
  const legacyUrl =
    receiptUrl && /^https?:\/\//i.test(receiptUrl) ? receiptUrl : null;
  const path = receiptPath ?? (legacyUrl ? null : receiptUrl);

  const signedQuery = useQuery({
    queryKey: expenseKeys.receipts(path ?? 'none'),
    enabled: Boolean(path),
    staleTime: 30 * 60 * 1000,
    queryFn: async () => (path ? createReceiptSignedUrl(path) : null),
  });

  if (legacyUrl) {
    return (
      <a
        href={legacyUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <Receipt className="h-4 w-4" aria-hidden="true" />
        View receipt
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </a>
    );
  }

  if (!path) return null;

  if (signedQuery.isLoading) {
    return <Skeleton className="h-24 w-40 rounded-md" />;
  }

  if (signedQuery.isError || !signedQuery.data) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-ink-muted">
        <ImageOff className="h-4 w-4" aria-hidden="true" />
        Receipt preview isn&apos;t available right now.
      </p>
    );
  }

  const signedUrl = signedQuery.data;
  return (
    <div className="space-y-2">
      <a
        href={signedUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="block w-fit overflow-hidden rounded-md border border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <img
          src={signedUrl}
          alt="Expense receipt"
          loading="lazy"
          className="max-h-48 w-auto max-w-full object-contain"
        />
      </a>
      <a
        href={signedUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
        Open receipt in a new tab
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
    </div>
  );
}
