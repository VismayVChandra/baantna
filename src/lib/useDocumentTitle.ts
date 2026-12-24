import { useEffect } from 'react';

const BASE_TITLE = 'Baantna — Manage your money. Share your expenses. Spend with purpose.';

/** Keeps the browser tab title in sync with the current screen. */
export function useDocumentTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · Baantna` : BASE_TITLE;
    return () => {
      document.title = BASE_TITLE;
    };
  }, [title]);
}
