import {
  Banknote,
  CreditCard,
  Landmark,
  Smartphone,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { paiseToDecimalString } from '../../lib/finance/money';
import type { BigIntLike } from '../spaces/types';
import type { SettlementMethod, SettlementStatus } from './types';

export function toPaise(value: BigIntLike | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  return typeof value === 'bigint' ? value : BigInt(value);
}

/** Plain input value for paise, dropping ".00" for whole amounts: 15000n -> "150". */
export function paiseToInput(paise: bigint): string {
  const decimal = paiseToDecimalString(paise);
  return decimal.endsWith('.00') ? decimal.slice(0, -3) : decimal;
}

export function isOpenSettlement(settlement: { status: SettlementStatus }): boolean {
  return settlement.status === 'pending' || settlement.status === 'disputed';
}

export interface SettlementMethodMeta {
  label: string;
  icon: LucideIcon;
}

export const SETTLEMENT_METHOD_META: Record<SettlementMethod, SettlementMethodMeta> = {
  upi: { label: 'UPI', icon: Smartphone },
  cash: { label: 'Cash', icon: Banknote },
  card: { label: 'Card', icon: CreditCard },
  bank_transfer: { label: 'Bank transfer', icon: Landmark },
  other: { label: 'Other', icon: Wallet },
};

export function settlementMethodMeta(method: string): SettlementMethodMeta {
  return (
    SETTLEMENT_METHOD_META[method as SettlementMethod] ?? SETTLEMENT_METHOD_META.other
  );
}

export interface SettlementStatusMeta {
  label: string;
  badge: string;
}

export const SETTLEMENT_STATUS_META: Record<SettlementStatus, SettlementStatusMeta> = {
  pending: {
    label: 'Awaiting confirmation',
    badge: 'bg-warning-soft text-warning-ink',
  },
  confirmed: {
    label: 'Confirmed',
    badge: 'bg-success-soft text-success-ink',
  },
  disputed: {
    label: 'Disputed',
    badge: 'bg-danger-soft text-danger-ink',
  },
  cancelled: {
    label: 'Cancelled',
    badge: 'bg-surface-2 text-ink-muted',
  },
  reversed: {
    label: 'Reversed',
    badge: 'bg-info-soft text-info-ink',
  },
};

export function settlementStatusMeta(status: string): SettlementStatusMeta {
  return (
    SETTLEMENT_STATUS_META[status as SettlementStatus] ?? {
      label: status,
      badge: 'bg-surface-2 text-ink-muted',
    }
  );
}

/** Confirmed payments can be reversed by the payee within this window. */
export const REVERSAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function canReverseSettlement(
  settlement: {
    status: SettlementStatus;
    to_user_id: string;
    confirmed_at: string | null;
  },
  currentUserId: string,
  now: number = Date.now(),
): boolean {
  if (settlement.status !== 'confirmed' || settlement.to_user_id !== currentUserId) return false;
  if (!settlement.confirmed_at) return false;
  const confirmedAt = new Date(settlement.confirmed_at).getTime();
  if (!Number.isFinite(confirmedAt)) return false;
  return now - confirmedAt <= REVERSAL_WINDOW_MS;
}
