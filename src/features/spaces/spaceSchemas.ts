import { z } from 'zod';
import { paiseToDecimalString, parseAmountToPaise } from '../../lib/finance/money';
import { SPACE_TYPES, type InvitationInput, type SpaceInput, type TripDetailsInput } from './types';

/** Generated invite codes: 8 chars, no 0/O/1/I lookalikes (matches DB check constraint). */
export const INVITE_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export const spaceFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Give the space a name')
      .max(80, 'Keep the name to 80 characters or fewer'),
    type: z.enum(SPACE_TYPES),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Pick a 3-letter currency code like INR'),
    description: z
      .string()
      .trim()
      .max(500, 'Keep the description to 500 characters or fewer'),
    coverImageUrl: z
      .string()
      .trim()
      .max(500, 'Keep the cover image link to 500 characters or fewer'),
    destination: z.string().trim(),
    startDate: z.string().trim(),
    endDate: z.string().trim(),
    budget: z.string().trim(),
  })
  .superRefine((values, ctx) => {
    if (values.coverImageUrl !== '' && !/^https:\/\//.test(values.coverImageUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['coverImageUrl'],
        message: 'Cover image links must start with https://',
      });
    }
    if (values.type !== 'trip') return;

    if (values.destination.length > 120) {
      ctx.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Keep the destination to 120 characters or fewer',
      });
    }
    if (values.startDate !== '' && !isValidIsoDate(values.startDate)) {
      ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Use a valid start date' });
    }
    if (values.endDate !== '' && !isValidIsoDate(values.endDate)) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Use a valid end date' });
    }
    if (
      isValidIsoDate(values.startDate) &&
      isValidIsoDate(values.endDate) &&
      values.endDate < values.startDate
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'The end date cannot be before the start date',
      });
    }
    if (values.budget !== '') {
      const parsed = parseAmountToPaise(values.budget);
      if (!parsed.ok) {
        ctx.addIssue({
          code: 'custom',
          path: ['budget'],
          message: parsed.code === 'empty' ? 'Enter a budget amount' : parsed.message,
        });
      } else if (parsed.paise <= 0n) {
        ctx.addIssue({ code: 'custom', path: ['budget'], message: 'Budget must be greater than zero' });
      }
    }
  });

export type SpaceFormValues = z.infer<typeof spaceFormSchema>;

export type SpaceFormDefaults = SpaceFormValues;

export function spaceFormDefaults(
  initial?: {
    name: string;
    type: SpaceFormValues['type'];
    currency: string;
    description: string | null;
    cover_image_url?: string | null;
    trip?: {
      destination: string | null;
      start_date: string | null;
      end_date: string | null;
      budget_paise: number | string | null;
    } | null;
  },
): SpaceFormDefaults {
  return {
    name: initial?.name ?? '',
    type: initial?.type ?? 'friends',
    currency: initial?.currency ?? 'INR',
    description: initial?.description ?? '',
    coverImageUrl: initial?.cover_image_url ?? '',
    destination: initial?.trip?.destination ?? '',
    startDate: initial?.trip?.start_date ?? '',
    endDate: initial?.trip?.end_date ?? '',
    budget: budgetToInput(initial?.trip?.budget_paise ?? null),
  };
}

/** 2500000 paise -> "25000"; 2500050 -> "25000.50". */
export function budgetToInput(paise: number | string | null): string {
  if (paise === null || paise === '') return '';
  try {
    return paiseToDecimalString(BigInt(paise)).replace(/\.00$/, '');
  } catch {
    return '';
  }
}

/** Convert validated form values into the RPC payload (trip keys only for trip spaces). */
export function buildSpaceInput(values: SpaceFormValues): SpaceInput {
  const description = values.description.trim();
  let trip: TripDetailsInput | null = null;
  if (values.type === 'trip') {
    let budgetPaise: string | null = null;
    if (values.budget !== '') {
      const parsed = parseAmountToPaise(values.budget);
      budgetPaise = parsed.ok ? parsed.paise.toString() : null;
    }
    trip = {
      destination: values.destination.trim() === '' ? null : values.destination.trim(),
      start_date: values.startDate === '' ? null : values.startDate,
      end_date: values.endDate === '' ? null : values.endDate,
      budget_paise: budgetPaise,
    };
  }
  return {
    name: values.name.trim(),
    type: values.type,
    description: description === '' ? null : description,
    cover_image_url: values.coverImageUrl.trim(),
    currency: values.currency.toUpperCase(),
    trip,
  };
}

export const inviteFormSchema = z.object({
  expiresInDays: z
    .number({ error: 'Pick how long the invite should last' })
    .int('Pick a whole number of days')
    .min(1, 'Invites must last at least 1 day')
    .max(30, 'Invites can last at most 30 days'),
  maxUses: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      if (value === '') return;
      if (!/^\d+$/.test(value)) {
        ctx.addIssue({ code: 'custom', message: 'Use a whole number, or leave blank for unlimited' });
        return;
      }
      const uses = Number(value);
      if (uses < 1 || uses > 500 || !Number.isSafeInteger(uses)) {
        ctx.addIssue({ code: 'custom', message: 'Lets between 1 and 500 people use it' });
      }
    }),
  revokeExisting: z.boolean(),
});

export type InviteFormValues = z.infer<typeof inviteFormSchema>;

export function inviteFormDefaults(): InviteFormValues {
  return { expiresInDays: 7, maxUses: '', revokeExisting: false };
}

export function buildInvitationInput(values: InviteFormValues): InvitationInput {
  return {
    expiresInDays: values.expiresInDays,
    maxUses: values.maxUses === '' ? null : Number(values.maxUses),
    revokeExisting: values.revokeExisting,
  };
}

export const joinCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Enter an invite code')
    .superRefine((value, ctx) => {
      if (!INVITE_CODE_RE.test(normalizeInviteCode(value))) {
        ctx.addIssue({ code: 'custom', message: 'Invite codes have 8 letters and numbers' });
      }
    }),
});

export type JoinCodeValues = z.infer<typeof joinCodeSchema>;
