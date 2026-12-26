import { cn } from '../../../lib/utils';
import { settlementMethodMeta, settlementStatusMeta } from '../format';

export function SettlementStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const meta = settlementStatusMeta(status);
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
        meta.badge,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

export function SettlementMethodIcon({
  method,
  className,
}: {
  method: string;
  className?: string;
}) {
  const meta = settlementMethodMeta(method);
  const Icon = meta.icon;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-ink-muted',
        className,
      )}
    >
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}
