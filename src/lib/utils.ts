import { clsx, type ClassValue } from 'clsx';

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

/** Up to two initials for an avatar fallback. */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Deterministic warm palette index from any id/string. */
const AVATAR_TONES = [
  'bg-[#FDE4D9] text-[#9A3412] dark:bg-[#4A2418] dark:text-[#FFC7B0]',
  'bg-[#DDF1EF] text-[#0B5C5E] dark:bg-[#123638] dark:text-[#8EE8E1]',
  'bg-[#FBF0D2] text-[#7A4E0A] dark:bg-[#3D3014] dark:text-[#F6D98A]',
  'bg-[#E5E8FD] text-[#3730A3] dark:bg-[#23264D] dark:text-[#B9BDFC]',
  'bg-[#E3F2E8] text-[#14683F] dark:bg-[#163524] dark:text-[#9BE5BC]',
  'bg-[#F9E3EC] text-[#9D2463] dark:bg-[#3F1B2E] dark:text-[#F7A8CF]',
];

export function avatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

/** Random key safe for idempotency (8–100 chars). Falls back if crypto is unavailable. */
export function newIdempotencyKey(prefix = 'baantna'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
