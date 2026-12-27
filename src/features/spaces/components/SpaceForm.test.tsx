// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spaceFormDefaults } from '../spaceSchemas';
import { SpaceForm } from './SpaceForm';

afterEach(cleanup);

const createDefaults = spaceFormDefaults({
  name: '',
  type: 'friends',
  currency: 'INR',
  description: null,
});

describe('SpaceForm (create)', () => {
  it('shows trip fields only when the Trip type is picked', async () => {
    const user = userEvent.setup();
    render(<SpaceForm mode="create" defaultValues={createDefaults} submitLabel="Create space" onSubmit={async () => true} />);

    expect(screen.getByRole('radio', { name: /Friends/i })).toBeChecked();
    expect(screen.queryByLabelText('Destination')).toBeNull();

    await user.click(screen.getByRole('radio', { name: /Trip/i }));

    expect(await screen.findByLabelText('Destination')).toBeTruthy();
    expect(screen.getByLabelText('Start date')).toBeTruthy();
    expect(screen.getByLabelText('End date')).toBeTruthy();
    expect(screen.getByLabelText('Budget (INR)')).toBeTruthy();
    expect(screen.getByLabelText(/Cover image/)).toBeTruthy();
  });

  it('rejects unsupported cover files with a friendly inline error', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(
      <SpaceForm
        mode="create"
        defaultValues={createDefaults}
        submitLabel="Create space"
        onSubmit={async () => true}
      />,
    );
    const fileInput = screen.getByLabelText(/Cover image/) as HTMLInputElement;
    const svg = new File(['<svg></svg>'], 'cover.svg', { type: 'image/svg+xml' });
    await user.upload(fileInput, svg);
    expect(await screen.findByText('Choose a JPG, PNG or WebP image.')).toBeTruthy();
  });

  it('validates required fields before calling onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);
    render(<SpaceForm mode="create" defaultValues={createDefaults} submitLabel="Create space" onSubmit={onSubmit} />);

    await user.click(screen.getByRole('button', { name: 'Create space' }));

    expect(await screen.findByText('Give the space a name')).toBeTruthy();
    expect(screen.getByLabelText(/Space name/).getAttribute('aria-invalid')).toBe('true');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits validated values with trimmed text and no trip payload for non-trip spaces', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);
    render(<SpaceForm mode="create" defaultValues={createDefaults} submitLabel="Create space" onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText(/Space name/), '  Flat 402  ');
    await user.type(screen.getByLabelText(/Description/), 'Rent and groceries');
    await user.click(screen.getByRole('button', { name: 'Create space' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Flat 402',
        type: 'friends',
        currency: 'INR',
        description: 'Rent and groceries',
      }),
    );
  });

  it('shows inline trip date and budget errors for trip spaces', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);
    render(
      <SpaceForm
        mode="create"
        defaultValues={{ ...createDefaults, type: 'trip' }}
        submitLabel="Create space"
        onSubmit={onSubmit}
      />,
    );

    await user.type(screen.getByLabelText(/Space name/), 'Goa');
    await user.type(screen.getByLabelText('Start date'), '2026-12-28');
    await user.type(screen.getByLabelText('End date'), '2026-12-20');
    await user.type(screen.getByLabelText('Budget (INR)'), '0');
    await user.click(screen.getByRole('button', { name: 'Create space' }));

    expect(await screen.findByText('The end date cannot be before the start date')).toBeTruthy();
    expect(screen.getByText('Budget must be greater than zero')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('SpaceForm (edit)', () => {
  const editDefaults = spaceFormDefaults({
    name: 'Goa Trip',
    type: 'trip',
    currency: 'INR',
    description: 'Five days',
    trip: { destination: 'Goa', start_date: '2026-12-28', end_date: '2027-01-02', budget_paise: 2500000 },
  });

  it('keeps the type fixed and disables saving until something changes', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);
    render(
      <SpaceForm
        mode="edit"
        defaultValues={editDefaults}
        submitLabel="Save changes"
        onSubmit={onSubmit}
      />,
    );

    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText(/space type stays the same/i)).toBeTruthy();

    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();

    const name = screen.getByLabelText(/Space name/);
    await user.clear(name);
    await user.type(name, 'Goa Trip 2027');
    expect(save).toBeEnabled();

    await user.click(save);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Goa Trip 2027',
        type: 'trip',
        destination: 'Goa',
        startDate: '2026-12-28',
        endDate: '2027-01-02',
        budget: '25000',
      }),
    );
    await waitFor(() => expect(save).toBeDisabled());
  });

  it('locks currency when financial activity exists', () => {
    render(
      <SpaceForm
        mode="edit"
        defaultValues={editDefaults}
        currencyLocked
        submitLabel="Save changes"
        onSubmit={async () => true}
      />,
    );

    expect(screen.getByLabelText('Currency')).toBeDisabled();
    expect(screen.getByText(/can't change once this space has .*financial activity/i)).toBeTruthy();
  });
});
