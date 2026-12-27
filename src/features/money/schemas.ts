import { z } from 'zod';
import { parseAmountToPaise } from '../../lib/finance/money';
import { defaultCategoryFor } from './categories';
import {
  isoFromDateInput,
  isValidIsoDate,
  localDateInputValue,
  paiseToInput,
  toPaise,
} from './format';
import {
  CATEGORY_KINDS,
  TX_TAGS,
  TX_TYPES,
  type CategoryKind,
  type PersonalCategoryRow,
  type PersonalTransactionPayload,
  type PersonalTransactionRow,
  type TxTag,
  type TxType,
} from './types';

export const transactionFormSchema = z
  .object({
    type: z.enum(TX_TYPES),
    amount: z.string(),
    title: z
      .string()
      .trim()
      .min(1, 'Give it a title')
      .max(120, 'Keep the title to 120 characters or fewer'),
    categoryId: z.string(),
    date: z.string().trim(),
    note: z.string().trim().max(1000, 'Keep the note to 1000 characters or fewer'),
    tag: z.union([z.enum(TX_TAGS), z.literal('')]),
    refundOf: z.string(),
  })
  .superRefine((values, ctx) => {
    const parsed = parseAmountToPaise(values.amount);
    if (!parsed.ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: parsed.code === 'empty' ? 'Enter an amount' : parsed.message,
      });
    } else if (parsed.paise <= 0n) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter an amount greater than zero' });
    }
    if (!isValidIsoDate(values.date)) {
      ctx.addIssue({ code: 'custom', path: ['date'], message: 'Pick a valid date' });
    }
    if (values.type !== 'refund' && values.categoryId.trim() === '') {
      ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Pick a category' });
    }
    if (values.type === 'refund' && values.refundOf.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['refundOf'],
        message: 'Choose the expense being refunded',
      });
    }
  });

export type TransactionFormValues = z.infer<typeof transactionFormSchema>;

export interface TransactionFormDefaultsOptions {
  type: TxType;
  categories: readonly PersonalCategoryRow[];
  existing?: PersonalTransactionRow | null;
  initialRefundOriginal?: PersonalTransactionRow | null;
}

export function transactionFormDefaults({
  type,
  categories,
  existing = null,
  initialRefundOriginal = null,
}: TransactionFormDefaultsOptions): TransactionFormValues {
  if (existing) {
    return {
      type: existing.type,
      amount: paiseToInput(toPaise(existing.amount_paise)),
      title: existing.title,
      categoryId: existing.category_id ?? '',
      date: localDateInputValue(existing.occurred_at),
      note: existing.note ?? '',
      tag: existing.tag ?? '',
      refundOf: existing.refund_of ?? '',
    };
  }
  if (type === 'refund' && initialRefundOriginal) {
    return {
      type: 'refund',
      amount: '',
      title: `Refund: ${initialRefundOriginal.title}`.slice(0, 120),
      categoryId: initialRefundOriginal.category_id ?? '',
      date: localDateInputValue(),
      note: '',
      tag: '',
      refundOf: initialRefundOriginal.id,
    };
  }
  const fallback = defaultCategoryFor(categories, type);
  return {
    type,
    amount: '',
    title: '',
    categoryId: fallback?.id ?? '',
    date: localDateInputValue(),
    note: '',
    tag: '',
    refundOf: '',
  };
}

export function buildPersonalTransactionPayload(
  values: TransactionFormValues,
  options: {
    existing?: PersonalTransactionRow | null;
    idempotencyKey?: string | null;
    now?: Date;
  } = {},
): PersonalTransactionPayload | null {
  const parsed = parseAmountToPaise(values.amount);
  if (!parsed.ok || parsed.paise <= 0n) return null;
  const { existing = null, idempotencyKey = null, now = new Date() } = options;
  const occurredAt = isoFromDateInput(values.date, existing?.occurred_at ?? null, now);
  if (!occurredAt) return null;

  const payload: PersonalTransactionPayload = {
    type: values.type,
    amount_paise: parsed.paise.toString(),
    title: values.title.trim(),
    note: values.note.trim() === '' ? null : values.note.trim(),
    tag: values.type === 'expense' && values.tag !== '' ? (values.tag as TxTag) : null,
    occurred_at: occurredAt,
  };
  if (values.type !== 'refund') {
    if (values.categoryId.trim() !== '') payload.category_id = values.categoryId.trim();
  } else if (values.refundOf.trim() !== '') {
    payload.refund_of = values.refundOf.trim();
  }
  if (idempotencyKey) payload.idempotency_key = idempotencyKey;
  return payload;
}

export const openingBalanceSchema = z.object({ amount: z.string() }).superRefine((values, ctx) => {
  const parsed = parseAmountToPaise(values.amount);
  if (!parsed.ok) {
    ctx.addIssue({
      code: 'custom',
      path: ['amount'],
      message: parsed.code === 'empty' ? 'Enter an amount' : parsed.message,
    });
  } else if (parsed.paise <= 0n) {
    ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter an amount greater than zero' });
  }
});

export type OpeningBalanceValues = z.infer<typeof openingBalanceSchema>;

export const categoryFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Give the category a name')
    .max(40, 'Keep the name to 40 characters or fewer'),
  kind: z.enum(CATEGORY_KINDS),
  icon: z.string().trim().max(40, 'Pick an icon'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a valid colour'),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export function categoryFormDefaults(kind: CategoryKind = 'expense'): CategoryFormValues {
  return {
    name: '',
    kind,
    icon: kind === 'income' ? 'coins' : 'receipt',
    color: kind === 'income' ? '#1E8E5A' : '#E4572E',
  };
}

export function parseCategoryColor(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#6B7280';
}
