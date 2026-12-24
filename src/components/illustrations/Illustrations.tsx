import { cn } from '../../lib/utils';

interface IllustrationProps {
  className?: string;
}

/** Flat, palette-driven illustrations for empty and "coming next" states. Decorative. */

export function WalletIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 260 180" fill="none" aria-hidden="true" className={cn('h-auto w-full', className)}>
      <circle cx="130" cy="94" r="70" fill="var(--surface-2)" />
      <circle cx="130" cy="94" r="86" stroke="var(--border)" strokeWidth="1.5" strokeDasharray="4 8" />

      {/* Card peeking out of the wallet */}
      <rect x="78" y="50" width="78" height="28" rx="8" fill="var(--accent-teal)" />
      <path d="M92 64h30" stroke="var(--bg)" strokeWidth="3" strokeLinecap="round" />

      {/* Wallet body */}
      <rect x="52" y="66" width="156" height="86" rx="20" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <rect x="52" y="66" width="156" height="26" rx="13" fill="var(--primary-soft)" />
      <path d="M68 122h58" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" strokeDasharray="2 7" />

      {/* Clasp */}
      <rect x="142" y="96" width="80" height="42" rx="14" fill="var(--primary)" />
      <circle cx="164" cy="117" r="8" fill="var(--bg)" opacity="0.92" />
      <circle cx="164" cy="117" r="3" fill="var(--primary)" />

      {/* Rupee coin */}
      <circle cx="84" cy="46" r="24" fill="var(--warning)" />
      <circle cx="84" cy="46" r="18" stroke="var(--bg)" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="3 5" />
      <text x="84" y="54" textAnchor="middle" fontSize="23" fontWeight="700" fill="var(--primary-ink)" fontFamily="Inter, sans-serif">
        ₹
      </text>

      {/* Sparkles */}
      <path d="M212 42l3 7.4 7.4 3-7.4 3-3 7.4-3-7.4-7.4-3 7.4-3z" fill="var(--accent-teal)" />
      <path d="M42 108l2.2 5.3 5.3 2.2-5.3 2.2-2.2 5.3-2.2-5.3-5.3-2.2 5.3-2.2z" fill="var(--warning)" />
    </svg>
  );
}

export function SpacesIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 260 180" fill="none" aria-hidden="true" className={cn('h-auto w-full', className)}>
      <circle cx="130" cy="92" r="70" fill="var(--surface-2)" />
      <circle cx="130" cy="92" r="86" stroke="var(--border)" strokeWidth="1.5" strokeDasharray="4 8" />

      {/* Friends around the table */}
      <path d="M40 114c0-14 11.6-25 26-25s26 11 26 25" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="66" cy="70" r="14" fill="var(--primary)" />

      <path d="M100 104c0-16 13.4-29 30-29s30 13 30 29" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="130" cy="46" r="16" fill="var(--accent-teal)" />

      <path d="M168 114c0-14 11.6-25 26-25s26 11 26 25" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="194" cy="70" r="14" fill="var(--warning)" />

      {/* Table with plates */}
      <ellipse cx="130" cy="126" rx="92" ry="24" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <circle cx="84" cy="121" r="16" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="2" />
      <circle cx="84" cy="121" r="7" fill="var(--warning)" />
      <circle cx="130" cy="127" r="16" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="2" />
      <circle cx="130" cy="127" r="7" fill="var(--primary)" />
      <circle cx="176" cy="121" r="16" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="2" />
      <circle cx="176" cy="121" r="7" fill="var(--accent-teal)" />

      {/* Floating bill */}
      <rect x="202" y="22" width="46" height="30" rx="9" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <path d="M212 33h26M212 41h16" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />

      <path d="M36 52l2.6 6.4 6.4 2.6-6.4 2.6L36 70l-2.6-6.4L27 61l6.4-2.6z" fill="var(--accent-teal)" />
      <path d="M232 112l2.2 5.3 5.3 2.2-5.3 2.2-2.2 5.3-2.2-5.3-5.3-2.2 5.3-2.2z" fill="var(--warning)" />
    </svg>
  );
}

export function GoalsIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 260 180" fill="none" aria-hidden="true" className={cn('h-auto w-full', className)}>
      <circle cx="130" cy="96" r="70" fill="var(--surface-2)" />
      <circle cx="130" cy="96" r="86" stroke="var(--border)" strokeWidth="1.5" strokeDasharray="4 8" />
      <ellipse cx="132" cy="155" rx="70" ry="8" fill="var(--border)" opacity="0.6" />

      {/* Piggy legs */}
      <rect x="94" y="136" width="16" height="19" rx="6" fill="var(--primary)" />
      <rect x="158" y="136" width="16" height="19" rx="6" fill="var(--primary)" />

      {/* Piggy body */}
      <ellipse cx="132" cy="104" rx="62" ry="44" fill="var(--primary)" />
      <ellipse cx="130" cy="104" rx="44" ry="28" fill="var(--primary-soft)" opacity="0.5" />

      {/* Ear, snout, eye */}
      <path d="M150 68l10-23 16 16z" fill="var(--primary)" />
      <rect x="186" y="94" width="26" height="24" rx="10" fill="var(--primary)" />
      <circle cx="195" cy="106" r="2.6" fill="var(--bg)" />
      <circle cx="204" cy="106" r="2.6" fill="var(--bg)" />
      <circle cx="164" cy="94" r="4" fill="var(--bg)" />

      {/* Coin slot */}
      <rect x="102" y="64" width="40" height="7" rx="3.5" fill="var(--bg)" opacity="0.85" />

      {/* Dropping coin */}
      <circle cx="122" cy="36" r="19" fill="var(--warning)" />
      <circle cx="122" cy="36" r="13" stroke="var(--bg)" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="3 5" />
      <text x="122" y="43" textAnchor="middle" fontSize="19" fontWeight="700" fill="var(--primary-ink)" fontFamily="Inter, sans-serif">
        ₹
      </text>

      <path d="M52 62l2.6 6.4 6.4 2.6-6.4 2.6L52 80l-2.6-6.4L43 71l6.4-2.6z" fill="var(--accent-teal)" />
      <path d="M212 42l2.2 5.3 5.3 2.2-5.3 2.2-2.2 5.3-2.2-5.3-5.3-2.2 5.3-2.2z" fill="var(--warning)" />
    </svg>
  );
}
