import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import type { SpaceFormValues } from '../spaceSchemas';

interface TripFieldsProps {
  idPrefix: string;
  currency: string;
  register: UseFormRegister<SpaceFormValues>;
  errors: FieldErrors<SpaceFormValues>;
}

/** Optional trip details: destination, date range and budget. All validated by spaceFormSchema. */
export function TripFields({ idPrefix, currency, register, errors }: TripFieldsProps) {
  const ids = {
    destination: `${idPrefix}-destination`,
    startDate: `${idPrefix}-start-date`,
    endDate: `${idPrefix}-end-date`,
    budget: `${idPrefix}-budget`,
  };

  return (
    <div className="space-y-4">
      <Field
        id={ids.destination}
        label="Destination"
        optional
        error={errors.destination?.message}
      >
        {(aria) => (
          <Input
            id={ids.destination}
            placeholder="e.g. Goa"
            maxLength={120}
            autoComplete="off"
            invalid={Boolean(errors.destination)}
            {...aria}
            {...register('destination')}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={ids.startDate} label="Start date" optional error={errors.startDate?.message}>
          {(aria) => (
            <Input
              id={ids.startDate}
              type="date"
              invalid={Boolean(errors.startDate)}
              {...aria}
              {...register('startDate')}
            />
          )}
        </Field>
        <Field id={ids.endDate} label="End date" optional error={errors.endDate?.message}>
          {(aria) => (
            <Input
              id={ids.endDate}
              type="date"
              invalid={Boolean(errors.endDate)}
              {...aria}
              {...register('endDate')}
            />
          )}
        </Field>
      </div>

      <Field
        id={ids.budget}
        label={`Budget (${currency})`}
        optional
        error={errors.budget?.message}
        hint="A soft cap for the whole trip. You can change it any time."
      >
        {(aria) => (
          <Input
            id={ids.budget}
            inputMode="decimal"
            placeholder="e.g. 25000"
            autoComplete="off"
            invalid={Boolean(errors.budget)}
            {...aria}
            {...register('budget')}
          />
        )}
      </Field>
    </div>
  );
}
