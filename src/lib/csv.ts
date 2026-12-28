/**
 * Small RFC 4180 CSV helpers shared by every export.
 *
 * Cells are escaped defensively against spreadsheet formula injection: values
 * beginning with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'`,
 * and fields with commas, quotes or newlines are quoted with doubled quotes.
 */

export type CsvValue = string | number | bigint | null | undefined;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function csvEscapeCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Serialises rows to RFC 4180 CSV with CRLF line endings. */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<CsvValue>>): string {
  return `${rows.map((row) => row.map(csvEscapeCell).join(',')).join('\r\n')}\r\n`;
}

/** Browser-only helper: triggers a UTF-8 CSV download. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
