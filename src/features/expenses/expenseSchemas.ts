/**
 * Expense draft state, validation, live split evaluation and RPC payload builders.
 *
 * The browser only shapes raw inputs; the server recomputes every share.
 * `evaluateExpenseDraft` reuses `computeExpense` (the mirror of the SQL split engine)
 * for live previews so the review panel matches what the server will store.
 */
import { z } from 'zod';
import {
  convertFxToPaise,
  formatPaise,
  parseAmountToPaise,
  parseRateToScaled,
  paiseToDecimalString,
} from '../../lib/finance/money';
import { allocate, computeExpense, type ExpenseInput, type SplitError, type SplitSpec } from '../../lib/finance/split';
import type {
  BigIntLike,
  ExpenseCategory,
  ExpenseDetail,
  ExpenseParticipant,
  ExpensePayload,
  ExpensePreview,
  ExpenseSplitMethod,
  PaymentMethod,
} from './types';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from './types';

const MAX_TITLE = 120;
const MAX_DESCRIPTION = 1000;
const MAX_PERCENT_BP = 10_000;

export interface ExpenseDraft {
  /** Base amount the user types (before charges; charges are not editable in this version). */
  amount: string;
  title: string;
  description: string;
  category: ExpenseCategory;
  paymentMethod: PaymentMethod;
  /** Value for a `<input type="datetime-local">` in the viewer's local time. */
  occurredAt: string;
  /** Single payer for now; the RPC accepts a list for future multi-payer UI. */
  payerId: string;
  splitMethod: ExpenseSplitMethod;
  /** Participants included in the split (order is preserved for display). */
  includedIds: string[];
  /** Exact amounts as typed, keyed by user id. */
  custom: Record<string, string>;
  /** Percentages as typed ("33.33"), keyed by user id. */
  percentages: Record<string, string>;
  /** Whole-number shares as typed ("2"), keyed by user id. */
  weights: Record<string, string>;
  /** Optional FX snapshot: what was actually paid in a different currency. */
  fxEnabled: boolean;
  originalCurrency: string;
  originalAmount: string;
  fxRate: string;
}

export interface ExpenseIssue {
  path: string;
  message: string;
}

export interface ExpenseEvalContext {
  currency: string;
  /** Every member of the space (active or past) who can appear on an expense. */
  memberIds: ReadonlySet<string>;
}

export interface ExpenseEvaluation {
  ok: boolean;
  basePaise: bigint | null;
  preview: ExpensePreview | null;
  issues: ExpenseIssue[];
}

export const ISSUE_PATHS = {
  amount: 'amount',
  title: 'title',
  description: 'description',
  occurredAt: 'occurredAt',
  payer: 'payer',
  participants: 'participants',
  split: 'split',
  originalCurrency: 'originalCurrency',
  originalAmount: 'originalAmount',
  fxRate: 'fxRate',
} as const;

export const customPath = (userId: string) => `custom.${userId}`;
export const percentPath = (userId: string) => `percent.${userId}`;
export const weightPath = (userId: string) => `weights.${userId}`;

function uniqueIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function toBigInt(value: BigIntLike): bigint {
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

/** Paise -> editable input value: "25000" -> "250", "25050" -> "250.50". */
export function paiseToInput(paise: BigIntLike | bigint | null | undefined): string {
  if (paise === null || paise === undefined || paise === '') return '';
  try {
    return paiseToDecimalString(BigInt(paise)).replace(/\.00$/, '');
  } catch {
    return '';
  }
}

/** Basis points -> percentage input text: 3334 -> "33.34", 5000 -> "50". */
export function bpToPercentInput(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${frac.toString().padStart(2, '0')}`.replace(/0$/, '');
}

/** Basis points -> labelled percent: 250 -> "2.5%", 10000 -> "100%". */
export function bpToPercentLabel(bp: number): string {
  return `${bpToPercentInput(bp)}%`;
}

export function parsePercentToBp(
  raw: string,
): { ok: true; bp: number } | { ok: false; message: string } {
  const s = raw.trim().replace(/%$/, '').trim();
  if (!s) return { ok: false, message: 'Enter a percentage' };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) {
    return { ok: false, message: 'Use a percentage like 25 or 33.33 (up to 2 decimals)' };
  }
  const [wholeRaw, fracRaw = ''] = s.split('.');
  const whole = Number(wholeRaw);
  const frac = Number((fracRaw + '00').slice(0, 2));
  const bp = whole * 100 + frac;
  if (bp > MAX_PERCENT_BP) return { ok: false, message: 'A percentage cannot exceed 100%' };
  return { ok: true, bp };
}

export function parseSharesWeight(
  raw: string,
): { ok: true; weight: number } | { ok: false; message: string } {
  const s = raw.trim();
  if (!s) return { ok: false, message: 'Enter shares, 0 or more' };
  if (!/^\d{1,6}$/.test(s)) return { ok: false, message: 'Use whole shares like 1, 2 or 3' };
  return { ok: true, weight: Number(s) };
}

/** `datetime-local` value ("2027-01-02T18:30") for a Date in local time. */
export function localDateTimeValue(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Random idempotency key for create_expense (8–100 chars). Kept stable across retries. */
export function newIdempotencyKey(): string {
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return `web-${webCrypto.randomUUID()}`;
  }
  const random = Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
  return `web-${Date.now().toString(36)}-${random}`;
}

/** Convert a `datetime-local` value to an ISO timestamp, or null when invalid. */
export function occurredAtToIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, sec] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = sec ? Number(sec) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const date = new Date(year, month - 1, day, hour, minute, second, 0);
  // Reject dates the Date constructor silently rolls over (e.g. 31 Feb).
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }
  return date.toISOString();
}

export function newExpenseDraft(input: {
  currentUserId: string;
  activeMemberIds: string[];
  now?: Date;
}): ExpenseDraft {
  const ids = uniqueIds(input.activeMemberIds);
  const weights: Record<string, string> = {};
  for (const id of ids) weights[id] = '1';
  return {
    amount: '',
    title: '',
    description: '',
    category: 'food',
    paymentMethod: 'upi',
    occurredAt: localDateTimeValue(input.now ?? new Date()),
    payerId: input.currentUserId,
    splitMethod: 'equal',
    includedIds: ids,
    custom: {},
    percentages: {},
    weights,
    fxEnabled: false,
    originalCurrency: '',
    originalAmount: '',
    fxRate: '',
  };
}

/** Even basis-point split (100% = 10000 bp); leftover bp go to the first people listed. */
export function evenPercentages(ids: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (ids.length === 0) return out;
  const base = Math.floor(MAX_PERCENT_BP / ids.length);
  const remainder = MAX_PERCENT_BP - base * ids.length;
  ids.forEach((id, index) => {
    out[id] = bpToPercentInput(base + (index < remainder ? 1 : 0));
  });
  return out;
}

/** Even exact amounts for a base, using the same largest-remainder allocation as the engine. */
export function evenCustomAmounts(ids: string[], basePaise: bigint): Record<string, string> {
  const out: Record<string, string> = {};
  if (ids.length === 0) return out;
  const shares = allocate(
    basePaise,
    ids.map((id) => ({ id, weight: 1n })),
  );
  for (const id of ids) out[id] = paiseToInput(shares.get(id) ?? 0n);
  return out;
}

/** Switch split method, seeding sensible starting values the first time a method is opened. */
export function withSplitMethod(draft: ExpenseDraft, method: ExpenseSplitMethod): ExpenseDraft {
  if (draft.splitMethod === method) return draft;
  const next: ExpenseDraft = { ...draft, splitMethod: method };
  const ids = uniqueIds(draft.includedIds);
  if (ids.length === 0) return next;

  if (method === 'percentage') {
    const allBlank = ids.every((id) => !(draft.percentages[id] ?? '').trim());
    if (allBlank) next.percentages = { ...draft.percentages, ...evenPercentages(ids) };
  } else if (method === 'shares') {
    const weights = { ...draft.weights };
    for (const id of ids) if (!(id in weights)) weights[id] = '1';
    next.weights = weights;
  } else if (method === 'custom') {
    const allBlank = ids.every((id) => !(draft.custom[id] ?? '').trim());
    const parsed = parseAmountToPaise(draft.amount);
    if (allBlank && parsed.ok && parsed.paise > 0n) {
      next.custom = { ...draft.custom, ...evenCustomAmounts(ids, parsed.paise) };
    }
  }
  return next;
}

export function withParticipantToggled(draft: ExpenseDraft, userId: string): ExpenseDraft {
  const included = draft.includedIds.includes(userId);
  const includedIds = included
    ? draft.includedIds.filter((id) => id !== userId)
    : [...draft.includedIds, userId];
  const next: ExpenseDraft = { ...draft, includedIds };
  if (!included && draft.splitMethod === 'shares' && !(userId in draft.weights)) {
    next.weights = { ...draft.weights, [userId]: '1' };
  }
  return next;
}

function customMismatchMessage(base: bigint, entered: bigint, currency: string): string {
  const diff = base - entered;
  if (diff > 0n) return `Amounts are short by ${formatPaise(diff, { currency })}`;
  return `Amounts are over by ${formatPaise(-diff, { currency })}`;
}

function splitErrorPath(err: SplitError): string {
  if (err.path === 'split.participants') return ISSUE_PATHS.participants;
  if (err.path.startsWith('payers')) return ISSUE_PATHS.payer;
  return ISSUE_PATHS.split;
}

/** Validate the draft and compute the live preview (null when the split cannot be computed yet). */
export function evaluateExpenseDraft(
  draft: ExpenseDraft,
  ctx: ExpenseEvalContext,
): ExpenseEvaluation {
  const issues: ExpenseIssue[] = [];
  const members = ctx.memberIds;

  const amountParsed = parseAmountToPaise(draft.amount);
  let basePaise: bigint | null = null;
  if (!amountParsed.ok) {
    issues.push({
      path: ISSUE_PATHS.amount,
      message: amountParsed.code === 'empty' ? 'Enter an amount' : amountParsed.message,
    });
  } else if (amountParsed.paise <= 0n) {
    issues.push({ path: ISSUE_PATHS.amount, message: 'Amount must be more than zero' });
  } else {
    basePaise = amountParsed.paise;
  }

  if (draft.fxEnabled) {
    const origCurrency = draft.originalCurrency.trim().toUpperCase();
    const currencyOk = /^[A-Z]{3}$/.test(origCurrency);
    if (!currencyOk) {
      issues.push({
        path: ISSUE_PATHS.originalCurrency,
        message: 'Use a 3-letter currency code like EUR',
      });
    } else if (origCurrency === ctx.currency.toUpperCase()) {
      issues.push({
        path: ISSUE_PATHS.originalCurrency,
        message: 'Choose a currency different from the space currency',
      });
    }
    const origParsed = parseAmountToPaise(draft.originalAmount);
    if (!origParsed.ok) {
      issues.push({
        path: ISSUE_PATHS.originalAmount,
        message:
          origParsed.code === 'empty' ? 'Enter the original amount' : origParsed.message,
      });
    } else if (origParsed.paise <= 0n) {
      issues.push({
        path: ISSUE_PATHS.originalAmount,
        message: 'Original amount must be more than zero',
      });
    }
    const rateText = draft.fxRate.trim();
    const ratePattern = /^[0-9]{1,10}(\.[0-9]{1,8})?$/;
    const rateScaled = ratePattern.test(rateText) ? parseRateToScaled(rateText) : null;
    if (!ratePattern.test(rateText) || rateScaled === null) {
      issues.push({
        path: ISSUE_PATHS.fxRate,
        message: 'Enter an exchange rate like 100.25 (up to 8 decimals)',
      });
    } else if (rateScaled <= 0n) {
      issues.push({
        path: ISSUE_PATHS.fxRate,
        message: 'Exchange rate must be more than zero',
      });
    } else if (
      basePaise !== null &&
      currencyOk &&
      origCurrency !== ctx.currency.toUpperCase() &&
      origParsed.ok &&
      origParsed.paise > 0n
    ) {
      const converted = convertFxToPaise(origParsed.paise, rateScaled);
      if (converted !== basePaise) {
        issues.push({
          path: ISSUE_PATHS.fxRate,
          message: `At this rate it converts to ${formatPaise(converted, { currency: ctx.currency })} — match the amount above or update it`,
        });
      }
    }
  }

  const title = draft.title.trim();
  if (title.length === 0) {
    issues.push({ path: ISSUE_PATHS.title, message: 'Give this expense a title' });
  } else if (title.length > MAX_TITLE) {
    issues.push({ path: ISSUE_PATHS.title, message: 'Keep the title to 120 characters or fewer' });
  }
  if (draft.description.trim().length > MAX_DESCRIPTION) {
    issues.push({ path: ISSUE_PATHS.description, message: 'Keep the note to 1000 characters or fewer' });
  }
  if (!occurredAtToIso(draft.occurredAt)) {
    issues.push({ path: ISSUE_PATHS.occurredAt, message: 'Enter a valid date and time' });
  }
  const payerValid = members.has(draft.payerId);
  if (!payerValid) issues.push({ path: ISSUE_PATHS.payer, message: 'Choose who paid' });

  const includedIds = uniqueIds(draft.includedIds);
  let participantsOk = false;
  if (includedIds.length === 0) {
    issues.push({ path: ISSUE_PATHS.participants, message: 'Choose at least one person to split with' });
  } else if (includedIds.some((id) => !members.has(id))) {
    issues.push({
      path: ISSUE_PATHS.participants,
      message: 'Someone in this split is not a member of this space',
    });
  } else {
    participantsOk = true;
  }

  let split: SplitSpec | null = null;
  if (basePaise !== null && participantsOk) {
    if (draft.splitMethod === 'equal') {
      split = { method: 'equal', participantIds: includedIds };
    } else if (draft.splitMethod === 'custom') {
      const shares: Record<string, bigint> = {};
      let parsedAll = true;
      for (const id of includedIds) {
        const parsed = parseAmountToPaise(draft.custom[id] ?? '');
        if (!parsed.ok) {
          parsedAll = false;
          issues.push({
            path: customPath(id),
            message: parsed.code === 'empty' ? 'Enter an amount, or 0' : parsed.message,
          });
        } else {
          shares[id] = parsed.paise;
        }
      }
      if (parsedAll) {
        const entered = Object.values(shares).reduce((acc, value) => acc + value, 0n);
        if (entered !== basePaise) {
          issues.push({
            path: ISSUE_PATHS.split,
            message: customMismatchMessage(basePaise, entered, ctx.currency),
          });
        } else {
          split = { method: 'custom', shares };
        }
      }
    } else if (draft.splitMethod === 'percentage') {
      const percentagesBp: Record<string, number> = {};
      let parsedAll = true;
      let sumBp = 0;
      for (const id of includedIds) {
        const parsed = parsePercentToBp(draft.percentages[id] ?? '');
        if (!parsed.ok) {
          parsedAll = false;
          issues.push({ path: percentPath(id), message: parsed.message });
        } else {
          percentagesBp[id] = parsed.bp;
          sumBp += parsed.bp;
        }
      }
      if (parsedAll) {
        if (sumBp !== MAX_PERCENT_BP) {
          const diff = MAX_PERCENT_BP - sumBp;
          issues.push({
            path: ISSUE_PATHS.split,
            message:
              diff > 0
                ? `Percentages are ${bpToPercentLabel(diff)} short of 100%`
                : `Percentages are ${bpToPercentLabel(-diff)} over 100%`,
          });
        } else {
          split = { method: 'percentage', percentagesBp };
        }
      }
    } else {
      const weights: Record<string, number> = {};
      let parsedAll = true;
      let weightSum = 0;
      for (const id of includedIds) {
        const parsed = parseSharesWeight(draft.weights[id] ?? '');
        if (!parsed.ok) {
          parsedAll = false;
          issues.push({ path: weightPath(id), message: parsed.message });
        } else {
          weights[id] = parsed.weight;
          weightSum += parsed.weight;
        }
      }
      if (parsedAll) {
        if (weightSum <= 0) {
          issues.push({
            path: ISSUE_PATHS.split,
            message: 'Give at least one person a share above zero',
          });
        } else {
          split = { method: 'shares', weights };
        }
      }
    }
  }

  let preview: ExpensePreview | null = null;
  if (split && basePaise !== null && payerValid) {
    const input: ExpenseInput = {
      baseAmountPaise: basePaise,
      split,
      payers: [{ userId: draft.payerId, amountPaise: basePaise }],
    };
    const result = computeExpense(input);
    if (result.ok) {
      preview = result;
    } else {
      for (const err of result.errors) {
        issues.push({ path: splitErrorPath(err), message: err.message });
      }
    }
  }

  return { ok: issues.length === 0 && preview !== null, basePaise, preview, issues };
}

/** `split_config` JSON for the RPC, or null when the draft's split inputs are incomplete. */
export function buildSplitConfig(draft: ExpenseDraft): Record<string, unknown> | null {
  const ids = uniqueIds(draft.includedIds);
  if (ids.length === 0) return null;
  if (draft.splitMethod === 'equal') return { participants: ids };

  if (draft.splitMethod === 'custom') {
    const shares: Record<string, string> = {};
    for (const id of ids) {
      const parsed = parseAmountToPaise(draft.custom[id] ?? '');
      if (!parsed.ok) return null;
      shares[id] = parsed.paise.toString();
    }
    return { shares };
  }

  if (draft.splitMethod === 'percentage') {
    const percentagesBp: Record<string, number> = {};
    for (const id of ids) {
      const parsed = parsePercentToBp(draft.percentages[id] ?? '');
      if (!parsed.ok) return null;
      percentagesBp[id] = parsed.bp;
    }
    return { percentages_bp: percentagesBp };
  }

  const weights: Record<string, number> = {};
  for (const id of ids) {
    const parsed = parseSharesWeight(draft.weights[id] ?? '');
    if (!parsed.ok) return null;
    weights[id] = parsed.weight;
  }
  return { weights };
}

/**
 * Build the raw RPC payload. Call only when `evaluateExpenseDraft(...).ok` is true.
 * The payload never includes computed shares or totals — the server resolves those.
 */
export function buildExpensePayload(
  draft: ExpenseDraft,
  ctx: { spaceId: string },
  options: { idempotencyKey?: string } = {},
): ExpensePayload {
  const amount = parseAmountToPaise(draft.amount);
  const splitConfig = buildSplitConfig(draft);
  const occurredAt = occurredAtToIso(draft.occurredAt);
  if (!amount.ok || amount.paise <= 0n || !splitConfig || !occurredAt) {
    throw new Error('invalid_expense_draft');
  }
  const description = draft.description.trim();
  const payload: ExpensePayload = {
    space_id: ctx.spaceId,
    title: draft.title.trim(),
    description: description === '' ? null : description,
    category: draft.category,
    occurred_at: occurredAt,
    payment_method: draft.paymentMethod,
    base_amount_paise: amount.paise.toString(),
    split_method: draft.splitMethod,
    split_config: splitConfig,
    payers: [{ user_id: draft.payerId, amount_paise: amount.paise.toString() }],
    original_currency: null,
    original_amount_paise: null,
    fx_rate: null,
  };
  if (draft.fxEnabled) {
    const currency = draft.originalCurrency.trim().toUpperCase();
    const orig = parseAmountToPaise(draft.originalAmount);
    const rateText = draft.fxRate.trim();
    const rateScaled = /^[0-9]{1,10}(\.[0-9]{1,8})?$/.test(rateText)
      ? parseRateToScaled(rateText)
      : null;
    if (
      !/^[A-Z]{3}$/.test(currency) ||
      !orig.ok ||
      orig.paise <= 0n ||
      rateScaled === null ||
      rateScaled <= 0n ||
      convertFxToPaise(orig.paise, rateScaled) !== amount.paise
    ) {
      throw new Error('invalid_expense_draft');
    }
    payload.original_currency = currency;
    payload.original_amount_paise = orig.paise.toString();
    payload.fx_rate = rateText;
  }
  if (options.idempotencyKey) payload.idempotency_key = options.idempotencyKey;
  return payload;
}

/**
 * Expenses our simple editor can safely round-trip. Itemized splits, extra charges and
 * multiple payers are created by other clients/API only — editing them here would silently
 * drop information, so the UI offers view + void instead.
 */
export function isSimplyEditable(detail: ExpenseDetail): boolean {
  const { expense, payers, items, charges } = detail;
  if (expense.split_method === 'itemized' || items.length > 0) return false;
  if (charges.length > 0) return false;
  if (payers.length > 1) return false;
  return true;
}

function baseShareOf(participant: ExpenseParticipant): bigint {
  const base = participant.breakdown?.base_paise;
  return base !== null && base !== undefined ? toBigInt(base) : toBigInt(participant.share_paise);
}

/**
 * Build an edit draft from a stored expense. Equal stays equal; exact amounts stay custom.
 * Percentage/share splits are not stored as weights, so they load as exact amounts
 * (identical rupees per person, no rounding drift). Itemized/charge/multi-payer expenses
 * are rejected by `isSimplyEditable` before this is used.
 */
export const expenseCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write a comment first')
    .max(500, 'Keep comments to 500 characters or fewer'),
});

export type ExpenseCommentValues = z.infer<typeof expenseCommentSchema>;

/** Optional void reason; blank is allowed (stored as null by the RPC). */
export const voidReasonSchema = z
  .string()
  .trim()
  .max(300, 'Keep the reason to 300 characters or fewer');

export function draftFromExpense(detail: ExpenseDetail): ExpenseDraft {
  const { expense, payers, participants } = detail;
  const includedIds = uniqueIds(participants.map((p) => p.user_id));
  const custom: Record<string, string> = {};
  const weights: Record<string, string> = {};
  for (const participant of participants) {
    custom[participant.user_id] = paiseToInput(baseShareOf(participant));
    weights[participant.user_id] = '1';
  }
  const splitMethod: ExpenseSplitMethod = expense.split_method === 'equal' ? 'equal' : 'custom';
  const occurred = new Date(expense.occurred_at);
  return {
    amount: paiseToInput(expense.base_amount_paise),
    title: expense.title,
    description: expense.description ?? '',
    category: EXPENSE_CATEGORIES.includes(expense.category) ? expense.category : 'general',
    paymentMethod: PAYMENT_METHODS.includes(expense.payment_method)
      ? expense.payment_method
      : 'other',
    occurredAt: localDateTimeValue(occurred),
    payerId: payers[0]?.user_id ?? expense.created_by,
    splitMethod,
    includedIds,
    custom,
    percentages: {},
    weights,
    fxEnabled:
      expense.original_currency !== null &&
      expense.original_amount_paise !== null &&
      expense.fx_rate !== null,
    originalCurrency: expense.original_currency ?? '',
    originalAmount:
      expense.original_amount_paise !== null ? paiseToInput(expense.original_amount_paise) : '',
    fxRate:
      expense.fx_rate !== null
        ? String(expense.fx_rate)
            .replace(/(\.\d*?)0+$/, '$1')
            .replace(/\.$/, '')
        : '',
  };
}
