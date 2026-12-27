import { z } from 'zod';
import { parseAmountToPaise } from '../../lib/finance/money';
import { isValidIsoDate, paiseToInput, toPaise } from '../money/format';
import type { GoalPayload, SavingsGoalRow } from './types';

/**
 * Goal form validation. `savedPaise` lets the edit form reject a target below what is
 * already saved with the same friendly copy the server uses.
 */
export function goalFormSchema(savedPaise: bigint = 0n) {
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, 'Give the goal a name')
        .max(80, 'Keep the name to 80 characters or fewer'),
      target: z.string().trim(),
      deadline: z.string().trim(),
      description: z.string().trim().max(500, 'Keep the description to 500 characters or fewer'),
      coverImageUrl: z
        .string()
        .trim()
        .max(500, 'Keep the cover image link to 500 characters or fewer'),
    })
    .superRefine((values, ctx) => {
      const parsed = parseAmountToPaise(values.target);
      if (!parsed.ok) {
        ctx.addIssue({
          code: 'custom',
          path: ['target'],
          message: parsed.code === 'empty' ? 'Enter a target amount' : parsed.message,
        });
      } else if (parsed.paise <= 0n) {
        ctx.addIssue({
          code: 'custom',
          path: ['target'],
          message: 'Enter a target amount greater than zero',
        });
      } else if (savedPaise > 0n && parsed.paise < savedPaise) {
        ctx.addIssue({
          code: 'custom',
          path: ['target'],
          message: 'The target cannot be less than what is already saved',
        });
      }
      if (values.deadline !== '' && !isValidIsoDate(values.deadline)) {
        ctx.addIssue({ code: 'custom', path: ['deadline'], message: 'Pick a valid deadline' });
      }
      if (values.coverImageUrl !== '' && !/^https:\/\//.test(values.coverImageUrl)) {
        ctx.addIssue({
          code: 'custom',
          path: ['coverImageUrl'],
          message: 'Cover image links must start with https://',
        });
      }
    });
}

export type GoalFormValues = z.infer<ReturnType<typeof goalFormSchema>>;

export function goalFormDefaults(goal?: SavingsGoalRow | null): GoalFormValues {
  if (!goal) {
    return {
      name: '',
      target: '',
      deadline: '',
      description: '',
      coverImageUrl: '',
    };
  }
  return {
    name: goal.name,
    target: paiseToInput(toPaise(goal.target_paise)),
    deadline: goal.deadline ?? '',
    description: goal.description ?? '',
    coverImageUrl: goal.cover_image_url ?? '',
  };
}

/**
 * Builds the `create_goal` payload. `update_goal` only accepts name, target, description
 * and deadline, so cover links are omitted when editing.
 */
export function buildGoalPayload(
  values: GoalFormValues,
  options: { includeCover?: boolean } = {},
): GoalPayload | null {
  const parsed = parseAmountToPaise(values.target);
  if (!parsed.ok || parsed.paise <= 0n) return null;
  const { includeCover = true } = options;
  const deadline = values.deadline.trim();
  const description = values.description.trim();
  const cover = values.coverImageUrl.trim();
  const payload: GoalPayload = {
    name: values.name.trim(),
    target_paise: parsed.paise.toString(),
    deadline: deadline === '' ? null : deadline,
    description: description === '' ? null : description,
  };
  if (includeCover) {
    payload.cover_image_url = cover === '' ? null : cover;
  }
  return payload;
}

/** Preset contribution/withdrawal amounts in paise (₹100, ₹500, ₹1000). */
export const GOAL_AMOUNT_PRESETS = [10_000n, 50_000n, 100_000n] as const;
