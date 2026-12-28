import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Sheet } from '../../components/ui/Sheet';
import { friendlyError } from '../../lib/errors';
import { parseAmountToPaise } from '../../lib/finance/money';
import { coolingOffLabel } from './format';
import { useCreateWishlistItem } from './queries';
import { WISHLIST_PRIORITIES, type WishlistPriority } from './types';

const COOLING_OPTIONS = [0, 6, 12, 24, 48, 72, 168] as const;

export interface WishlistFormSheetProps {
  open: boolean;
  onClose: () => void;
}

/** Bottom sheet to add a wishlist item with a cooling-off period. Mounts fresh each open. */
export function WishlistFormSheet({ open, onClose }: WishlistFormSheetProps) {
  if (!open) return null;
  return <WishlistFormSheetContent onClose={onClose} />;
}

function WishlistFormSheetContent({ onClose }: { onClose: () => void }) {
  const createMutation = useCreateWishlistItem();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [priority, setPriority] = useState<WishlistPriority>('medium');
  const [coolingHours, setCoolingHours] = useState('24');
  const [deadline, setDeadline] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const handleSubmit = async () => {
    const nextErrors: Record<string, string> = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 1) nextErrors.name = 'Give the item a name.';
    else if (trimmedName.length > 100) nextErrors.name = 'Keep the name to 100 characters or fewer.';

    let pricePaise: bigint | null = null;
    if (price.trim() !== '') {
      const parsed = parseAmountToPaise(price);
      if (!parsed.ok) nextErrors.price = parsed.message;
      else if (parsed.paise <= 0n) nextErrors.price = 'Enter a price above zero, or leave it blank.';
      else pricePaise = parsed.paise;
    }

    const hours = Number(coolingHours);
    if (!Number.isInteger(hours) || hours < 0 || hours > 720) {
      nextErrors.cooling = 'Choose a cooling-off period between 0 and 720 hours.';
    }
    if (description.trim().length > 500) {
      nextErrors.description = 'Keep the description to 500 characters or fewer.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setServerError(null);
    try {
      await createMutation.mutateAsync({
        name: trimmedName,
        estimated_price_paise: pricePaise === null ? null : pricePaise.toString(),
        description: description.trim() || null,
        priority,
        purchase_deadline: deadline || null,
        cooling_off_hours: hours,
      });
      toast.success(
        hours > 0
          ? `Added — cooling off for ${coolingOffLabel(hours).toLowerCase()}`
          : 'Added — ready to decide right away',
      );
      onClose();
    } catch (err) {
      const message = friendlyError(err);
      setServerError(message);
      toast.error(message);
    }
  };

  return (
    <Sheet
      open
      onClose={createMutation.isPending ? () => undefined : onClose}
      title="Add to wishlist"
      description="Pause before buying. We'll nudge you when the cooling-off period ends."
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        {serverError && (
          <p
            role="alert"
            className="rounded-md border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink"
          >
            {serverError}
          </p>
        )}

        <Field id="wishlist-name" label="What do you want?" error={errors.name}>
          {(aria) => (
            <Input
              id="wishlist-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Noise-cancelling headphones"
              invalid={Boolean(errors.name)}
              autoComplete="off"
              {...aria}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="wishlist-price" label="Estimated price" error={errors.price} optional>
            {(aria) => (
              <Input
                id="wishlist-price"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder="e.g. 2499"
                inputMode="decimal"
                invalid={Boolean(errors.price)}
                {...aria}
              />
            )}
          </Field>
          <Field id="wishlist-priority" label="Priority">
            {(aria) => (
              <Select
                id="wishlist-priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value as WishlistPriority)}
                {...aria}
              >
                {WISHLIST_PRIORITIES.map((option) => (
                  <option key={option} value={option}>
                    {option === 'high' ? 'High' : option === 'low' ? 'Low' : 'Medium'}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <Field
          id="wishlist-cooling"
          label="Cooling-off period"
          error={errors.cooling}
          hint="You can still change your mind at any time. Set to 0 if you're sure."
        >
          {(aria) => (
            <Select
              id="wishlist-cooling"
              value={coolingHours}
              onChange={(event) => setCoolingHours(event.target.value)}
              invalid={Boolean(errors.cooling)}
              {...aria}
            >
              {COOLING_OPTIONS.map((hours) => (
                <option key={hours} value={hours}>
                  {coolingOffLabel(hours)}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field id="wishlist-deadline" label="Buy before" hint="Optional — when do you actually need it?" optional>
          {(aria) => (
            <Input
              id="wishlist-deadline"
              type="date"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              {...aria}
            />
          )}
        </Field>

        <Field id="wishlist-description" label="Notes" error={errors.description} optional>
          {(aria) => (
            <Textarea
              id="wishlist-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Why do you want it? What will it replace?"
              invalid={Boolean(errors.description)}
              {...aria}
            />
          )}
        </Field>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={createMutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={createMutation.isPending}>
            Add to wishlist
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
