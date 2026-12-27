import {
  Baby,
  BedDouble,
  BookOpen,
  Briefcase,
  BusFront,
  Car,
  Coffee,
  Coins,
  Droplets,
  Dumbbell,
  Film,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  MoreHorizontal,
  Music,
  PawPrint,
  PiggyBank,
  Plane,
  ReceiptText,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Stethoscope,
  Ticket,
  UtensilsCrossed,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { CategoryKind, PersonalCategoryRow, TxTag, TxType } from './types';

export const DEFAULT_CATEGORY_COLOR = '#6B7280';

export const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  utensils: UtensilsCrossed,
  'shopping-basket': ShoppingBasket,
  bus: BusFront,
  bed: BedDouble,
  ticket: Ticket,
  'shopping-bag': ShoppingBag,
  film: Film,
  'book-open': BookOpen,
  home: House,
  zap: Zap,
  'heart-pulse': HeartPulse,
  gift: Gift,
  droplets: Droplets,
  receipt: ReceiptText,
  'more-horizontal': MoreHorizontal,
  'piggy-bank': PiggyBank,
  briefcase: Briefcase,
  laptop: Laptop,
  coins: Coins,
  coffee: Coffee,
  music: Music,
  gamepad: Gamepad2,
  dumbbell: Dumbbell,
  plane: Plane,
  'paw-print': PawPrint,
  'graduation-cap': GraduationCap,
  smartphone: Smartphone,
  shirt: Shirt,
  baby: Baby,
  car: Car,
  fuel: Fuel,
  stethoscope: Stethoscope,
  landmark: Landmark,
};

export const CATEGORY_ICON_KEYS = Object.keys(CATEGORY_ICON_MAP);

export const CATEGORY_COLOR_PRESETS = [
  '#E4572E',
  '#C2401D',
  '#F2B441',
  '#B7791F',
  '#1E8E5A',
  '#0F8B8D',
  '#2A6F97',
  '#2563EB',
  '#5E60CE',
  '#7B4B94',
  '#C43D5B',
  '#8D6E63',
  '#6B7280',
  '#141A22',
] as const;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: string | null | undefined): value is string {
  return Boolean(value && HEX_COLOR_RE.test(value));
}

export interface CategoryVisual {
  name: string;
  iconKey: string;
  Icon: LucideIcon;
  color: string;
}

export function categoryVisual(
  category?: Pick<PersonalCategoryRow, 'name' | 'icon' | 'color'> | null,
  fallbackName = 'Uncategorised',
): CategoryVisual {
  const iconKey = category?.icon?.trim() || 'receipt';
  return {
    name: category?.name?.trim() || fallbackName,
    iconKey: CATEGORY_ICON_MAP[iconKey] ? iconKey : 'receipt',
    Icon: CATEGORY_ICON_MAP[iconKey] ?? ReceiptText,
    color: isHexColor(category?.color) ? category.color : DEFAULT_CATEGORY_COLOR,
  };
}

export interface TagMeta {
  label: string;
  hint: string;
  badge: string;
}

export const TX_TAG_META: Record<TxTag, TagMeta> = {
  necessary: {
    label: 'Necessary',
    hint: 'Something you needed',
    badge: 'bg-info-soft text-info-ink',
  },
  planned: {
    label: 'Planned',
    hint: 'Already in your plan',
    badge: 'bg-success-soft text-success-ink',
  },
  unplanned: {
    label: 'Unplanned',
    hint: 'Came up out of the blue',
    badge: 'bg-warning-soft text-warning-ink',
  },
  impulse: {
    label: 'Impulse',
    hint: 'A spontaneous buy',
    badge: 'bg-primary-soft text-primary-strong',
  },
};

export const TX_TAG_ORDER: TxTag[] = ['necessary', 'planned', 'unplanned', 'impulse'];

export const TX_TYPE_LABEL: Record<TxType, string> = {
  income: 'Income',
  expense: 'Expense',
  refund: 'Refund',
};

export function categoryKindLabel(kind: CategoryKind | TxType): string {
  return kind === 'income' ? 'Income' : 'Expense';
}

/** Default pick for a transaction type: General / Other Income, else first active category of that kind. */
export function defaultCategoryFor(
  categories: readonly PersonalCategoryRow[],
  type: TxType,
): PersonalCategoryRow | null {
  const kind: CategoryKind = type === 'income' ? 'income' : 'expense';
  const active = categories.filter((c) => !c.is_archived && (c.kind === kind || c.kind === type));
  return (
    active.find((c) => c.user_id === null && c.system_key === (type === 'income' ? 'other_income' : 'general')) ??
    active[0] ??
    null
  );
}
