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
import {
  allocate,
  computeExpense,
  type ChargeAllocation,
  type ChargeInput,
  type ChargeKind,
  type ExpenseInput,
  type ExpenseItemInput,
  type PayerInput,
  type SplitError,
  type SplitSpec,
} from '../../lib/finance/split';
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

export const CHARGE_KINDS: ChargeKind[] = ['fee', 'tax', 'tip', 'service', 'discount', 'other'];
export const CHARGE_ALLOCATIONS: ChargeAllocation[] = ['equal', 'proportional', 'exact'];
export const DRAFT_SPLIT_METHODS: ExpenseSplitMethod[] = [
  'equal',
  'custom',
  'percentage',
  'shares',
  'itemized',
];

export interface ExpenseChargeDraft {
  kind: ChargeKind;
  label: string;
  /** Positive amount as typed; the sign is derived from `kind` (discount → negative). */
  amount: string;
  allocation: ChargeAllocation;
  /** Positive exact amounts as typed, keyed by user id (signed on build). */
  exact: Record<string, string>;
}

export interface ExpenseItemDraft {
  name: string;
  /** Positive item amount as typed. */
  amount: string;
  participantIds: string[];
  /** Equal among the item's participants, or exact custom amounts. */
  ruleMethod: 'equal' | 'custom';
  /** Exact amounts as typed, keyed by user id (used when ruleMethod is custom). */
  custom: Record<string, string>;
}

export interface ExpenseDraft {
  /** Base amount the user types (before charges). */
  amount: string;
  title: string;
  description: string;
  category: ExpenseCategory;
  paymentMethod: PaymentMethod;
  /** Value for a `<input type="datetime-local">` in the viewer's local time. */
  occurredAt: string;
  /** Primary payer. When `extraPayers` is non-empty this payer covers the remainder. */
  payerId: string;
  /** Additional payers who paid a fixed part of the total. */
  extraPayers: Array<{ userId: string; amount: string }>;
  splitMethod: ExpenseSplitMethod;
  /** Participants included in the split (order is preserved for display). */
  includedIds: string[];
  /** Exact amounts as typed, keyed by user id. */
  custom: Record<string, string>;
  /** Percentages as typed ("33.33"), keyed by user id. */
  percentages: Record<string, string>;
  /** Whole-number shares as typed ("2"), keyed by user id. */
  weights: Record<string, string>;
  /** Extra charges (fees, tax, tips, discounts). */
  charges: ExpenseChargeDraft[];
  /** Itemized lines when splitMethod is 'itemized'. */
  items: ExpenseItemDraft[];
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
  charges: 'charges',
  items: 'items',
  originalCurrency: 'originalCurrency',
  originalAmount: 'originalAmount',
  fxRate: 'fxRate',
} as const;

export const customPath = (userId: string) => `custom.${userId}`;
export const percentPath = (userId: string) => `percent.${userId}`;
export const weightPath = (userId: string) => `weights.${userId}`;
export const chargePath = (index: number, field?: string) =>
  field ? `charges.${index}.${field}` : `charges.${index}`;
export const itemPath = (index: number, field?: string) =>
  field ? `items.${index}.${field}` : `items.${index}`;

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
    extraPayers: [],
    splitMethod: 'equal',
    includedIds: ids,
    custom: {},
    percentages: {},
    weights,
    charges: [],
    items: [],
    fxEnabled: false,
    originalCurrency: '',
    originalAmount: '',
    fxRate: '',
  };
}

export function newChargeDraft(): ExpenseChargeDraft {
  return { kind: 'tax', label: '', amount: '', allocation: 'proportional', exact: {} };
}

export function newItemDraft(participantIds: string[], amount = ''): ExpenseItemDraft {
  return {
    name: '',
    amount,
    participantIds: uniqueIds(participantIds),
    ruleMethod: 'equal',
    custom: {},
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
  } else if (method === 'itemized') {
    if (draft.items.length === 0) {
      next.items = [newItemDraft(ids, draft.amount)];
    }
  }
  return next;
}

export function withChargeAdded(draft: ExpenseDraft): ExpenseDraft {
  return { ...draft, charges: [...draft.charges, newChargeDraft()] };
}

export function withChargeRemoved(draft: ExpenseDraft, index: number): ExpenseDraft {
  return { ...draft, charges: draft.charges.filter((_, i) => i !== index) };
}

export function withItemAdded(
  draft: ExpenseDraft,
  participantIds: string[],
  amount = '',
): ExpenseDraft {
  return { ...draft, items: [...draft.items, newItemDraft(participantIds, amount)] };
}

export function withItemRemoved(draft: ExpenseDraft, index: number): ExpenseDraft {
  return { ...draft, items: draft.items.filter((_, i) => i !== index) };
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
  const itemMatch = /^split\.items\[(\d+)\](?:\.(.+))?$/.exec(err.path);
  if (itemMatch) {
    const field = itemMatch[2];
    if (!field) return ISSUE_PATHS.items;
    if (field.startsWith('participants')) return itemPath(Number(itemMatch[1]), 'participants');
    if (field.startsWith('amountPaise')) return itemPath(Number(itemMatch[1]), 'amount');
    return itemPath(Number(itemMatch[1]), 'rule');
  }
  if (err.path === 'split.items') return ISSUE_PATHS.items;
  const chargeMatch = /^charges\[(\d+)\](?:\.(.+))?$/.exec(err.path);
  if (chargeMatch) {
    const field = chargeMatch[2] ?? '';
    return chargePath(
      Number(chargeMatch[1]),
      field.startsWith('amount') ? 'amount' : field.startsWith('exact') ? 'exact' : undefined,
    );
  }
  return ISSUE_PATHS.split;
}

function parseExactChargeMap(
  raw: Record<string, string>,
  ids: string[],
  chargeAmount: bigint,
  currency: string,
  index: number,
  issues: ExpenseIssue[],
): { ok: true; amounts: Record<string, bigint> } | { ok: false } {
  let ok = true;
  let sum = 0n;
  const amounts: Record<string, bigint> = {};
  for (const id of ids) {
    const text = (raw[id] ?? '').trim();
    if (!text) continue;
    const parsed = parseAmountToPaise(text);
    if (!parsed.ok) {
      ok = false;
      issues.push({ path: chargePath(index, 'exact'), message: parsed.message });
      continue;
    }
    sum += parsed.paise;
    if (parsed.paise > 0n) amounts[id] = parsed.paise;
  }
  const abs = chargeAmount < 0n ? -chargeAmount : chargeAmount;
  if (ok && sum !== abs) {
    const diff = abs - sum;
    issues.push({
      path: chargePath(index, 'exact'),
      message:
        diff > 0n
          ? `Assigned amounts are short by ${formatPaise(diff, { currency })}`
          : `Assigned amounts are over by ${formatPaise(-diff, { currency })}`,
    });
    ok = false;
  }
  return ok ? { ok: true, amounts } : { ok: false };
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

  // ---------- payers ----------
  let payersOk = members.has(draft.payerId);
  if (!payersOk) issues.push({ path: ISSUE_PATHS.payer, message: 'Choose who paid' });
  const extras: Array<{ userId: string; paise: bigint }> = [];
  const seenPayerIds = new Set([draft.payerId]);
  for (const extra of draft.extraPayers) {
    if (!members.has(extra.userId)) {
      payersOk = false;
      issues.push({ path: ISSUE_PATHS.payer, message: 'A payer is not a member of this space' });
      continue;
    }
    if (seenPayerIds.has(extra.userId)) {
      payersOk = false;
      issues.push({ path: ISSUE_PATHS.payer, message: 'A payer is listed twice — combine their amounts' });
      continue;
    }
    seenPayerIds.add(extra.userId);
    const parsed = parseAmountToPaise(extra.amount);
    if (!parsed.ok) {
      payersOk = false;
      issues.push({
        path: ISSUE_PATHS.payer,
        message: parsed.code === 'empty' ? 'Enter what this payer paid' : parsed.message,
      });
      continue;
    }
    if (parsed.paise <= 0n) {
      payersOk = false;
      issues.push({ path: ISSUE_PATHS.payer, message: 'Each payer amount must be more than zero' });
      continue;
    }
    extras.push({ userId: extra.userId, paise: parsed.paise });
  }

  // ---------- participants / split ----------
  const includedIds = uniqueIds(draft.includedIds);
  let participantsOk = false;
  if (draft.splitMethod !== 'itemized') {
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
  }

  let split: SplitSpec | null = null;
  if (draft.splitMethod === 'itemized') {
    // Itemized lines carry their own participant lists; the shared list seeds new items.
    const items: ExpenseItemInput[] = [];
    let itemsOk = true;
    if (draft.items.length === 0) {
      issues.push({ path: ISSUE_PATHS.items, message: 'Add at least one item' });
      itemsOk = false;
    }
    draft.items.forEach((item, index) => {
      const name = item.name.trim();
      if (name.length === 0) {
        itemsOk = false;
        issues.push({ path: itemPath(index, 'name'), message: 'Give the item a name' });
      } else if (name.length > 120) {
        itemsOk = false;
        issues.push({ path: itemPath(index, 'name'), message: 'Keep item names to 120 characters or fewer' });
      }
      const itemAmountParsed = parseAmountToPaise(item.amount);
      if (!itemAmountParsed.ok) {
        itemsOk = false;
        issues.push({
          path: itemPath(index, 'amount'),
          message: itemAmountParsed.code === 'empty' ? 'Enter an item amount' : itemAmountParsed.message,
        });
      }
      const ids = uniqueIds(item.participantIds);
      if (ids.length === 0) {
        itemsOk = false;
        issues.push({ path: itemPath(index, 'participants'), message: 'Choose who shared this item' });
      } else if (ids.some((id) => !members.has(id))) {
        itemsOk = false;
        issues.push({ path: itemPath(index, 'participants'), message: 'Someone on this item is not a member of this space' });
      }
      if (!itemAmountParsed.ok || ids.length === 0) return;
      if (item.ruleMethod === 'custom') {
        const amounts: Record<string, bigint> = {};
        let parsedAll = true;
        let sum = 0n;
        for (const id of ids) {
          const parsed = parseAmountToPaise(item.custom[id] ?? '');
          if (!parsed.ok) {
            parsedAll = false;
            issues.push({
              path: itemPath(index, 'rule'),
              message: parsed.code === 'empty' ? 'Enter an amount, or 0, for everyone' : parsed.message,
            });
          } else {
            amounts[id] = parsed.paise;
            sum += parsed.paise;
          }
        }
        if (parsedAll && sum !== itemAmountParsed.paise) {
          parsedAll = false;
          issues.push({
            path: itemPath(index, 'rule'),
            message: customMismatchMessage(itemAmountParsed.paise, sum, ctx.currency),
          });
        }
        if (!parsedAll) {
          itemsOk = false;
          return;
        }
        items.push({ name, amountPaise: itemAmountParsed.paise, participantIds: ids, rule: { method: 'custom', amounts } });
      } else {
        items.push({ name, amountPaise: itemAmountParsed.paise, participantIds: ids });
      }
    });
    if (itemsOk && basePaise !== null) {
      // Let computeExpense validate the item sum and rule inputs too.
      split = { method: 'itemized', items };
    } else if (itemsOk) {
      split = { method: 'itemized', items };
    }
  } else if (basePaise !== null && participantsOk) {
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

  // Participant ids for exact charge allocation: item participants for itemized, else included.
  const splitIds =
    draft.splitMethod === 'itemized'
      ? uniqueIds(draft.items.flatMap((item) => item.participantIds))
      : includedIds;

  // ---------- charges ----------
  const charges: ChargeInput[] = [];
  let chargesTotal = 0n;
  let chargesOk = true;
  draft.charges.forEach((charge, index) => {
    const label = charge.label.trim();
    if (label.length > 60) {
      chargesOk = false;
      issues.push({ path: chargePath(index, 'label'), message: 'Keep charge labels to 60 characters or fewer' });
    }
    const parsed = parseAmountToPaise(charge.amount);
    if (!parsed.ok) {
      chargesOk = false;
      issues.push({
        path: chargePath(index, 'amount'),
        message: parsed.code === 'empty' ? 'Enter an amount' : parsed.message,
      });
      return;
    }
    if (parsed.paise <= 0n) {
      chargesOk = false;
      issues.push({ path: chargePath(index, 'amount'), message: 'Enter an amount greater than zero' });
      return;
    }
    const signed = charge.kind === 'discount' ? -parsed.paise : parsed.paise;
    chargesTotal += signed;
    if (charge.allocation === 'exact') {
      const exact = parseExactChargeMap(charge.exact, splitIds, signed, ctx.currency, index, issues);
      if (!exact.ok) {
        chargesOk = false;
        return;
      }
      const exactAmounts: Record<string, bigint> = {};
      for (const [id, amount] of Object.entries(exact.amounts)) {
        exactAmounts[id] = charge.kind === 'discount' ? -amount : amount;
      }
      charges.push({
        kind: charge.kind,
        label,
        amountPaise: signed,
        allocation: 'exact',
        exactAmounts,
      });
    } else {
      charges.push({
        kind: charge.kind,
        label,
        amountPaise: signed,
        allocation: charge.allocation,
      });
    }
  });

  // ---------- payer amounts (need total) ----------
  let payers: PayerInput[] | null = null;
  if (payersOk && basePaise !== null && chargesOk) {
    const total = basePaise + chargesTotal;
    if (extras.length === 0) {
      payers = [{ userId: draft.payerId, amountPaise: total }];
    } else {
      const extraSum = extras.reduce((acc, entry) => acc + entry.paise, 0n);
      const remainder = total - extraSum;
      if (remainder <= 0n) {
        issues.push({
          path: ISSUE_PATHS.payer,
          message:
            extraSum === total
              ? 'Other payers cover the whole total — leave at least some for you'
              : `Other payers are over the total by ${formatPaise(-remainder, { currency: ctx.currency })}`,
        });
      } else {
        payers = [
          { userId: draft.payerId, amountPaise: remainder },
          ...extras.map((entry) => ({ userId: entry.userId, amountPaise: entry.paise })),
        ];
      }
    }
  }

  let preview: ExpensePreview | null = null;
  if (split && basePaise !== null && payers) {
    const input: ExpenseInput = {
      baseAmountPaise: basePaise,
      split,
      charges: chargesOk ? charges : [],
      payers,
    };
    const result = computeExpense(input);
    if (result.ok) {
      preview = result;
    } else {
      // Avoid piling duplicate messages onto a field that already has one.
      for (const err of result.errors) {
        const path = splitErrorPath(err);
        if (!issues.some((existing) => existing.path === path && existing.message === err.message)) {
          issues.push({ path, message: err.message });
        }
      }
    }
  }

  return { ok: issues.length === 0 && preview !== null, basePaise, preview, issues };
}

function splitParticipantIds(draft: ExpenseDraft): string[] {
  if (draft.splitMethod === 'itemized') {
    return uniqueIds(draft.items.flatMap((item) => item.participantIds));
  }
  return uniqueIds(draft.includedIds);
}

function buildChargePayloads(draft: ExpenseDraft): NonNullable<ExpensePayload['charges']> {
  const ids = splitParticipantIds(draft);
  return draft.charges.map((charge) => {
    const parsed = parseAmountToPaise(charge.amount);
    if (!parsed.ok || parsed.paise <= 0n) throw new Error('invalid_expense_draft');
    const signed = charge.kind === 'discount' ? -parsed.paise : parsed.paise;
    const allocationConfig: Record<string, string> = {};
    if (charge.allocation === 'exact') {
      let sum = 0n;
      for (const id of ids) {
        const text = (charge.exact[id] ?? '').trim();
        if (!text) continue;
        const value = parseAmountToPaise(text);
        if (!value.ok) throw new Error('invalid_expense_draft');
        sum += value.paise;
        if (value.paise > 0n) {
          allocationConfig[id] = (signed < 0n ? -value.paise : value.paise).toString();
        }
      }
      const abs = signed < 0n ? -signed : signed;
      if (sum !== abs) throw new Error('invalid_expense_draft');
    }
    return {
      kind: charge.kind,
      label: charge.label.trim(),
      amount_paise: signed.toString(),
      allocation: charge.allocation,
      allocation_config: allocationConfig,
    };
  });
}

function buildItemPayloads(draft: ExpenseDraft): NonNullable<ExpensePayload['items']> {
  return draft.items.map((item) => {
    const name = item.name.trim();
    const parsed = parseAmountToPaise(item.amount);
    const ids = uniqueIds(item.participantIds);
    if (name.length === 0 || name.length > 120 || !parsed.ok || ids.length === 0) {
      throw new Error('invalid_expense_draft');
    }
    if (item.ruleMethod === 'custom') {
      const amounts: Record<string, string> = {};
      let sum = 0n;
      for (const id of ids) {
        const value = parseAmountToPaise(item.custom[id] ?? '');
        if (!value.ok) throw new Error('invalid_expense_draft');
        amounts[id] = value.paise.toString();
        sum += value.paise;
      }
      if (sum !== parsed.paise) throw new Error('invalid_expense_draft');
      return {
        name,
        amount_paise: parsed.paise.toString(),
        participant_ids: ids,
        rule: { method: 'custom' as const, amounts },
      };
    }
    return {
      name,
      amount_paise: parsed.paise.toString(),
      participant_ids: ids,
      rule: { method: 'equal' as const },
    };
  });
}

function buildPayersPayload(
  draft: ExpenseDraft,
  totalPaise: bigint,
): ExpensePayload['payers'] {
  if (draft.extraPayers.length === 0) {
    return [{ user_id: draft.payerId, amount_paise: totalPaise.toString() }];
  }
  let extraSum = 0n;
  const extras: ExpensePayload['payers'] = [];
  for (const extra of draft.extraPayers) {
    const parsed = parseAmountToPaise(extra.amount);
    if (!parsed.ok || parsed.paise <= 0n) throw new Error('invalid_expense_draft');
    extraSum += parsed.paise;
    extras.push({ user_id: extra.userId, amount_paise: parsed.paise.toString() });
  }
  const remainder = totalPaise - extraSum;
  if (remainder <= 0n) throw new Error('invalid_expense_draft');
  return [{ user_id: draft.payerId, amount_paise: remainder.toString() }, ...extras];
}

/** `split_config` JSON for the RPC, or null when the draft's split inputs are incomplete. */
export function buildSplitConfig(draft: ExpenseDraft): Record<string, unknown> | null {
  if (draft.splitMethod === 'itemized') return {};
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
  const charges = buildChargePayloads(draft);
  const chargesTotal = charges.reduce((acc, charge) => acc + BigInt(charge.amount_paise), 0n);
  const totalPaise = amount.paise + chargesTotal;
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
    payers: buildPayersPayload(draft, totalPaise),
    original_currency: null,
    original_amount_paise: null,
    fx_rate: null,
  };
  if (charges.length > 0) payload.charges = charges;
  if (draft.splitMethod === 'itemized') payload.items = buildItemPayloads(draft);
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
 * Every expense we can load is now editable (including itemized lines, charges and
 * multiple payers); `draftFromExpense` reconstructs an equivalent draft.
 */
export function isSimplyEditable(_detail: ExpenseDetail): boolean {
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

/** Rebuild an equivalent per-user split when an item's stored rule is percentage/shares. */
function itemCustomShares(
  item: ExpenseDetail['items'][number],
  ids: string[],
): Record<string, string> {
  const amount = toBigInt(item.amount_paise);
  const config = (item.split_config ?? {}) as Record<string, unknown>;
  if (amount <= 0n) {
    return Object.fromEntries(ids.map((id) => [id, '0']));
  }
  let spec: SplitSpec | null = null;
  if (item.split_method === 'custom') {
    const raw = (config.shares ?? config.amounts ?? {}) as Record<string, unknown>;
    const shares: Record<string, bigint> = {};
    for (const id of ids) shares[id] = toBigInt(String(raw[id] ?? '0'));
    spec = { method: 'custom', shares };
  } else if (item.split_method === 'percentage') {
    const raw = (config.percentages_bp ?? config.percentagesBp ?? {}) as Record<string, unknown>;
    const percentagesBp: Record<string, number> = {};
    for (const id of ids) percentagesBp[id] = Number(raw[id] ?? 0);
    spec = { method: 'percentage', percentagesBp };
  } else if (item.split_method === 'shares') {
    const raw = (config.weights ?? {}) as Record<string, unknown>;
    const weights: Record<string, number> = {};
    for (const id of ids) weights[id] = Number(raw[id] ?? 0);
    spec = { method: 'shares', weights };
  }
  if (spec) {
    const result = computeExpense({
      baseAmountPaise: amount,
      split: spec,
      payers: [{ userId: ids[0]!, amountPaise: amount }],
    });
    if (result.ok) {
      const shares = new Map(result.shares.map((share) => [share.userId, share.sharePaise]));
      return Object.fromEntries(ids.map((id) => [id, paiseToInput(shares.get(id) ?? 0n)]));
    }
  }
  return evenCustomAmounts(ids, amount);
}

export function draftFromExpense(detail: ExpenseDetail): ExpenseDraft {
  const { expense, payers, participants, items, itemParticipants, charges } = detail;
  const includedIds = uniqueIds(participants.map((p) => p.user_id));
  const custom: Record<string, string> = {};
  const weights: Record<string, string> = {};
  for (const participant of participants) {
    custom[participant.user_id] = paiseToInput(baseShareOf(participant));
    weights[participant.user_id] = '1';
  }
  const isItemized = expense.split_method === 'itemized' || items.length > 0;
  const splitMethod: ExpenseSplitMethod = isItemized
    ? 'itemized'
    : expense.split_method === 'equal'
      ? 'equal'
      : 'custom';
  const occurred = new Date(expense.occurred_at);
  const orderedPayers = [...payers].sort((a, b) => {
    const diff = toBigInt(b.amount_paise) - toBigInt(a.amount_paise);
    return diff > 0n ? 1 : diff < 0n ? -1 : a.user_id.localeCompare(b.user_id);
  });
  const extraPayers = orderedPayers
    .slice(1)
    .map((payer) => ({ userId: payer.user_id, amount: paiseToInput(payer.amount_paise) }));
  const orderedItems = [...items].sort((a, b) => Number(a.position) - Number(b.position));
  const itemDrafts: ExpenseItemDraft[] = orderedItems.map((item) => {
    const explicit = uniqueIds(
      itemParticipants.filter((entry) => entry.item_id === item.id).map((entry) => entry.user_id),
    );
    const ids = explicit.length > 0 ? explicit : includedIds;
    if (item.split_method === 'equal') {
      return {
        name: item.name,
        amount: paiseToInput(item.amount_paise),
        participantIds: ids,
        ruleMethod: 'equal',
        custom: {},
      };
    }
    return {
      name: item.name,
      amount: paiseToInput(item.amount_paise),
      participantIds: ids,
      ruleMethod: 'custom',
      custom: itemCustomShares(item, ids),
    };
  });
  const orderedCharges = [...charges].sort((a, b) => Number(a.position) - Number(b.position));
  const chargeDrafts: ExpenseChargeDraft[] = orderedCharges.map((charge) => {
    const exact: Record<string, string> = {};
    if (charge.allocation === 'exact' && charge.allocation_config) {
      for (const [userId, value] of Object.entries(charge.allocation_config)) {
        const amount = toBigInt(String(value));
        exact[userId] = paiseToInput(amount < 0n ? -amount : amount);
      }
    }
    const rawAmount = toBigInt(charge.amount_paise);
    return {
      kind: charge.kind,
      label: charge.label ?? '',
      amount: paiseToInput(rawAmount < 0n ? -rawAmount : rawAmount),
      allocation: charge.allocation,
      exact,
    };
  });
  return {
    amount: paiseToInput(expense.base_amount_paise),
    title: expense.title,
    description: expense.description ?? '',
    category: EXPENSE_CATEGORIES.includes(expense.category) ? expense.category : 'general',
    paymentMethod: PAYMENT_METHODS.includes(expense.payment_method)
      ? expense.payment_method
      : 'other',
    occurredAt: localDateTimeValue(occurred),
    payerId: orderedPayers[0]?.user_id ?? expense.created_by,
    extraPayers,
    splitMethod,
    includedIds,
    custom,
    percentages: {},
    weights,
    charges: chargeDrafts,
    items: itemDrafts,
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
