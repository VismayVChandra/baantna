import {
  Banknote,
  BedDouble,
  BookOpen,
  BusFront,
  CreditCard,
  Droplets,
  Equal,
  Film,
  Gift,
  HeartPulse,
  House,
  Landmark,
  MoreHorizontal,
  Percent,
  ReceiptText,
  Scale,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Ticket,
  UtensilsCrossed,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { ChargeKind } from '../../lib/finance/split';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type AnySplitMethod,
  type ExpenseCategory,
  type ExpenseSplitMethod,
  type PaymentMethod,
} from './types';

export interface CategoryMeta {
  label: string;
  icon: LucideIcon;
  /** Soft tile colours for chips and category pickers. */
  tile: string;
}

export const CATEGORY_META: Record<ExpenseCategory, CategoryMeta> = {
  food: { label: 'Food & dining', icon: UtensilsCrossed, tile: 'bg-primary-soft text-primary-strong' },
  groceries: { label: 'Groceries', icon: ShoppingBasket, tile: 'bg-success-soft text-success-ink' },
  transport: { label: 'Transport', icon: BusFront, tile: 'bg-info-soft text-info-ink' },
  accommodation: { label: 'Stay & accommodation', icon: BedDouble, tile: 'bg-warning-soft text-warning-ink' },
  activities: { label: 'Activities', icon: Ticket, tile: 'bg-teal-soft text-link' },
  shopping: { label: 'Shopping', icon: ShoppingBag, tile: 'bg-primary-soft text-primary-strong' },
  utilities: { label: 'Utilities', icon: Droplets, tile: 'bg-info-soft text-info-ink' },
  entertainment: { label: 'Entertainment', icon: Film, tile: 'bg-teal-soft text-link' },
  health: { label: 'Health', icon: HeartPulse, tile: 'bg-danger-soft text-danger-ink' },
  education: { label: 'Education', icon: BookOpen, tile: 'bg-success-soft text-success-ink' },
  rent: { label: 'Rent / hostel', icon: House, tile: 'bg-warning-soft text-warning-ink' },
  bills: { label: 'Bills & recharge', icon: Zap, tile: 'bg-info-soft text-info-ink' },
  gifts: { label: 'Gifts & donations', icon: Gift, tile: 'bg-primary-soft text-primary-strong' },
  general: { label: 'General', icon: ReceiptText, tile: 'bg-surface-2 text-ink-muted' },
  other: { label: 'Other', icon: MoreHorizontal, tile: 'bg-surface-2 text-ink-muted' },
};

export const CATEGORY_ORDER: ExpenseCategory[] = [...EXPENSE_CATEGORIES];

export function categoryMeta(category: string): CategoryMeta {
  return CATEGORY_META[category as ExpenseCategory] ?? CATEGORY_META.general;
}

export interface PaymentMethodMeta {
  label: string;
  icon: LucideIcon;
}

export const PAYMENT_METHOD_META: Record<PaymentMethod, PaymentMethodMeta> = {
  upi: { label: 'UPI', icon: Smartphone },
  cash: { label: 'Cash', icon: Banknote },
  card: { label: 'Card', icon: CreditCard },
  bank_transfer: { label: 'Bank transfer', icon: Landmark },
  other: { label: 'Other', icon: Wallet },
};

export const PAYMENT_METHOD_ORDER: PaymentMethod[] = [...PAYMENT_METHODS];

export function paymentMethodMeta(method: string): PaymentMethodMeta {
  return PAYMENT_METHOD_META[method as PaymentMethod] ?? PAYMENT_METHOD_META.other;
}

export interface SplitMethodMeta {
  label: string;
  short: string;
  hint: string;
  icon: LucideIcon;
}

export const SPLIT_METHOD_META: Record<Exclude<ExpenseSplitMethod, 'itemized'>, SplitMethodMeta> = {
  equal: {
    label: 'Equally',
    short: 'Equal',
    hint: 'Everyone included pays the same share.',
    icon: Equal,
  },
  custom: {
    label: 'Exact amounts',
    short: 'Custom',
    hint: 'Type exactly what each person owes — it must add up to the total.',
    icon: Scale,
  },
  percentage: {
    label: 'Percentages',
    short: '%',
    hint: 'Each person pays a percentage — they must add up to 100%.',
    icon: Percent,
  },
  shares: {
    label: 'Shares',
    short: 'Shares',
    hint: 'Give people whole-number parts, e.g. 2 shares vs 1.',
    icon: ReceiptText,
  },
};

export function splitMethodMeta(method: AnySplitMethod): SplitMethodMeta {
  if (method === 'itemized') {
    return {
      label: 'By item',
      short: 'By item',
      hint: 'Each item is split among the people who shared it.',
      icon: ReceiptText,
    };
  }
  return SPLIT_METHOD_META[method as Exclude<ExpenseSplitMethod, 'itemized'>] ?? SPLIT_METHOD_META.equal;
}

export const CHARGE_KIND_LABEL: Record<ChargeKind, string> = {
  fee: 'Fee',
  tax: 'Tax',
  tip: 'Tip',
  service: 'Service charge',
  discount: 'Discount',
  other: 'Other',
};
