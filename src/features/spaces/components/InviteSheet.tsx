import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Copy, Link2, Ticket } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Select } from '../../../components/ui/Input';
import { Sheet } from '../../../components/ui/Sheet';
import { copyToClipboard } from '../../../lib/clipboard';
import { friendlyError } from '../../../lib/errors';
import { appUrl } from '../../../lib/supabase';
import { describeInviteExpiry } from '../format';
import { useCreateInvitation } from '../queries';
import {
  buildInvitationInput,
  inviteFormDefaults,
  inviteFormSchema,
  type InviteFormValues,
} from '../spaceSchemas';
import { inviteLink } from '../spaceMeta';
import type { SpaceInvitation } from '../types';

const EXPIRY_OPTIONS = [
  { days: 1, label: '1 day' },
  { days: 3, label: '3 days' },
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
];

export interface InviteSheetProps {
  open: boolean;
  onClose: () => void;
  spaceId: string;
  spaceName: string;
  /** Number of currently active invites, used to offer "revoke existing". */
  activeInviteCount?: number;
}

/**
 * Create an invitation. After success the sheet stays open with the link and code
 * ready to copy, so the invite can be shared straight away.
 */
export function InviteSheet({ open, onClose, spaceId, spaceName, activeInviteCount = 0 }: InviteSheetProps) {
  const [created, setCreated] = useState<SpaceInvitation | null>(null);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);

  const createInvite = useCreateInvitation(spaceId);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteFormSchema),
    defaultValues: inviteFormDefaults(),
  });

  // Clear the previous invite as soon as the sheet closes, so reopening starts fresh.
  const handleClose = useCallback(() => {
    setCreated(null);
    setCopied(null);
    reset(inviteFormDefaults());
    onClose();
  }, [onClose, reset]);

  const submit = handleSubmit(async (values) => {
    try {
      const invitation = await createInvite.mutateAsync(buildInvitationInput(values));
      setCreated(invitation);
      setCopied(null);
      toast.success('Invite created');
    } catch (err) {
      toast.error(friendlyError(err));
    }
  });

  const handleCopy = async (kind: 'link' | 'code', text: string) => {
    const ok = await copyToClipboard(text);
    if (!ok) {
      toast.error('Could not copy automatically — select the text and copy it.');
      return;
    }
    setCopied(kind);
    toast.success(kind === 'link' ? 'Invite link copied' : 'Invite code copied');
  };

  const link = created
    ? inviteLink(created.token, appUrl() || (typeof window !== 'undefined' ? window.location.origin : ''))
    : '';

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title={created ? 'Invite ready to share' : 'Invite people'}
      description={
        created
          ? `Anyone who opens this link or enters the code joins ${spaceName}.`
          : `Create a link or code for ${spaceName}. Only owners and admins can invite.`
      }
    >
      {created ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">Invite link</p>
            <div className="flex items-stretch gap-2">
              <Input
                aria-label="Invite link"
                readOnly
                value={link}
                onFocus={(event) => event.currentTarget.select()}
                className="min-w-0 flex-1 text-sm"
              />
              <Button
                variant="secondary"
                onClick={() => void handleCopy('link', link)}
                aria-label="Copy invite link"
                className="shrink-0 px-4"
              >
                {copied === 'link' ? (
                  <Check className="h-4 w-4 text-success-ink" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                Copy
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface-2/60 p-4 text-center">
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
              <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
              Or share this code
            </p>
            <p className="mt-2 font-mono text-3xl font-bold tracking-[0.28em] text-ink">{created.code}</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleCopy('code', created.code)}
              className="mt-3"
            >
              {copied === 'code' ? (
                <Check className="h-4 w-4 text-success-ink" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              Copy code
            </Button>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {describeInviteExpiry(created.expires_at)} ·{' '}
            {created.max_uses === null
              ? 'Unlimited uses'
              : `Up to ${created.max_uses} ${created.max_uses === 1 ? 'use' : 'uses'}`}
            . You can revoke it any time from Invites.
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              onClick={() => {
                setCreated(null);
                setCopied(null);
                reset(inviteFormDefaults());
              }}
            >
              Create another
            </Button>
            <Button onClick={handleClose} className="sm:min-w-32">
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5">
          <Field id="invite-expires" label="Invite lasts" error={errors.expiresInDays?.message}>
            {(aria) => (
              <Select
                id="invite-expires"
                invalid={Boolean(errors.expiresInDays)}
                {...aria}
                {...register('expiresInDays', { valueAsNumber: true })}
              >
                {EXPIRY_OPTIONS.map((option) => (
                  <option key={option.days} value={option.days}>
                    {option.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          <Field
            id="invite-max-uses"
            label="Maximum uses"
            optional
            error={errors.maxUses?.message}
            hint="Leave blank for no limit. Otherwise between 1 and 500 people."
          >
            {(aria) => (
              <Input
                id="invite-max-uses"
                inputMode="numeric"
                placeholder="Unlimited"
                autoComplete="off"
                invalid={Boolean(errors.maxUses)}
                {...aria}
                {...register('maxUses')}
              />
            )}
          </Field>

          {activeInviteCount > 0 && (
            <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface-2/50 p-3.5">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-primary-strong"
                {...register('revokeExisting')}
              />
              <span>
                <span className="block text-sm font-medium text-ink">Revoke existing active invites</span>
                <span className="block text-xs leading-relaxed text-ink-muted">
                  {activeInviteCount} active {activeInviteCount === 1 ? 'invite' : 'invites'} will stop working
                  straight away.
                </span>
              </span>
            </label>
          )}

          <div className="rounded-md bg-teal-soft/60 px-4 py-3 text-xs leading-relaxed text-ink">
            <span className="flex items-start gap-2">
              <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-link" aria-hidden="true" />
              Invite links look like <code className="font-mono">/join/&lt;token&gt;</code>. People without an
              account can create one and come straight back.
            </span>
          </div>

          <Button type="submit" fullWidth size="lg" loading={createInvite.isPending}>
            Create invite
          </Button>
        </form>
      )}
    </Sheet>
  );
}
