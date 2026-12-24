import { Check, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from './Card';

export interface UpNextCardProps {
  illustration: ReactNode;
  badge?: string;
  heading: string;
  lead: string;
  points: string[];
  footnote?: string;
  action?: ReactNode;
}

/** "Coming next phase" panel: explains what is already live and what lands next, with no fake data. */
export function UpNextCard({
  illustration,
  badge = 'Next phase',
  heading,
  lead,
  points,
  footnote,
  action,
}: UpNextCardProps) {
  return (
    <Card className="overflow-hidden">
      <div className="grid gap-0 md:grid-cols-[1.05fr_0.95fr]">
        <div className="p-6 sm:p-8">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-3 py-1 text-xs font-semibold text-link">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {badge}
          </p>
          <h2 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-[28px]">{heading}</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{lead}</p>
          <ul className="mt-5 space-y-2.5 text-sm text-ink">
            {points.map((point) => (
              <li key={point} className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          {action && <div className="mt-6">{action}</div>}
        </div>
        <div className="flex flex-col justify-center border-t border-border bg-surface-2/60 p-6 sm:p-8 md:border-l md:border-t-0">
          <div className="mx-auto w-full max-w-xs">{illustration}</div>
          {footnote && <p className="mt-4 text-center text-xs leading-relaxed text-ink-muted">{footnote}</p>}
        </div>
      </div>
    </Card>
  );
}
