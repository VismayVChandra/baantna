/**
 * Personal transaction CSV export.
 *
 * Exports a flat table that opens cleanly in spreadsheets: dates are plain
 * yyyy-mm-dd, amounts are decimal strings in the currency's major unit, and all
 * free-text cells pass through the formula-injection-safe CSV escaper.
 */
import { toCsv, type CsvValue } from '../../lib/csv';
import { paiseToDecimalString } from '../../lib/finance/money';
import type { PersonalCategoryRow, PersonalTransactionRow } from './types';
import { formatTransactionDate, toPaise } from './format';

export interface PersonalTransactionsExportInput {
  transactions: readonly PersonalTransactionRow[];
  categories: readonly PersonalCategoryRow[];
  currency: string;
}

function compareTransactions(a: PersonalTransactionRow, b: PersonalTransactionRow): number {
  const byOccurred = b.occurred_at.localeCompare(a.occurred_at);
  if (byOccurred !== 0) return byOccurred;
  return b.created_at.localeCompare(a.created_at);
}

/** Builds RFC 4180 CSV for the given transactions, newest first. */
export function buildPersonalTransactionsCsv(input: PersonalTransactionsExportInput): string {
  const categoryById = new Map(input.categories.map((category) => [category.id, category] as const));
  const transactions = [...input.transactions].sort(compareTransactions);
  const titleById = new Map(transactions.map((tx) => [tx.id, tx.title] as const));

  const rows: CsvValue[][] = [
    [
      'Date',
      'Type',
      'Title',
      'Category',
      'Amount',
      'Currency',
      'Tag',
      'Note',
      'Refund of',
      'Refund of transaction ID',
      'Recorded at',
      'Transaction ID',
    ],
  ];

  for (const tx of transactions) {
    const category = tx.category_id ? categoryById.get(tx.category_id) : undefined;
    const refundOfTitle = tx.refund_of ? titleById.get(tx.refund_of) ?? '' : '';
    rows.push([
      formatTransactionDate(tx.occurred_at, 'yyyy-MM-dd'),
      tx.type,
      tx.title,
      category?.name ?? 'Uncategorised',
      paiseToDecimalString(toPaise(tx.amount_paise)),
      input.currency,
      tx.tag ?? '',
      tx.note ?? '',
      refundOfTitle,
      tx.refund_of ?? '',
      tx.created_at,
      tx.id,
    ]);
  }

  return toCsv(rows);
}

/** Safe download filename, e.g. "baantna-transactions-2026-12-28.csv". */
export function personalTransactionsFileName(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `baantna-transactions-${year}-${month}-${day}.csv`;
}
