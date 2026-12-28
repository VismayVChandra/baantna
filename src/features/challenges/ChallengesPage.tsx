import {
  CalendarDays,
  Check,
  Flag,
  Info,
  Plus,
  Sparkles,
  Target,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, format, isValid, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field } from '../../components/ui/Field';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Sheet } from '../../components/ui/Sheet';
import { Skeleton } from '../../components/ui/Skeleton';
import { friendlyError } from '../../lib/errors';
import { formatPaise, parseAmountToPaise } from '../../lib/finance/money';
import { cn } from '../../lib/utils';
import { goalProgress, paiseToInput } from '../goals/format';
import { useGoals } from '../goals/queries';
import {
  challengeDaysLeft,
  challengeProgressPercent,
  challengeStatusLabel,
  challengeUnitLabel,
  formatChallengeValue,
  formatShortDate,
  isChallengeDayOpen,
  localIsoDate,
  toPaise,
} from '../purpose/format';
import {
  useAbandonChallenge,
  useChallenges,
  useCheckinChallenge,
  useCreateChallenge,
} from '../purpose/queries';
import type { ChallengeUnit, ChallengeWithProgress } from '../purpose/types';
import { CHALLENGE_TEMPLATES, CUSTOM_TEMPLATE_KEY, type ChallengeTemplate } from './templates';

const STATUS_BADGE: Record<ChallengeWithProgress['status'], string> = {
  active: 'bg-success-soft text-success-ink',
  completed: 'bg-primary-soft text-primary-strong',
  abandoned: 'bg-surface-2 text-ink-muted',
  expired: 'bg-surface-2 text-ink-muted',
};

/** Financial challenges: opt-in, private, gentle, and abandonable at any time. */
export default function ChallengesPage() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const challengesQuery = useChallenges(user?.id);
  const goalsQuery = useGoals(user?.id, currency);
  const abandonMutation = useAbandonChallenge();
  const [createOpen, setCreateOpen] = useState(false);
  const [abandonTarget, setAbandonTarget] = useState<ChallengeWithProgress | null>(null);

  const challenges = challengesQuery.data ?? [];
  const active = challenges.filter((item) => item.status === 'active');
  const finished = challenges.filter((item) => item.status !== 'active');

  const goalName = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of goalsQuery.data ?? []) map.set(item.goal.id, item.goal.name);
    return map;
  }, [goalsQuery.data]);

  const handleAbandon = async () => {
    if (!abandonTarget) return;
    try {
      await abandonMutation.mutateAsync(abandonTarget.id);
      toast.success('Challenge ended — no penalty, no guilt');
      setAbandonTarget(null);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const todayKey = localIsoDate();

  return (
    <div>
      <PageHeader
        title="Challenges"
        eyebrow="Goals & purpose"
        description="Small, opt-in challenges to build a habit. Private to you, with no leaderboards and no penalty for stopping."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/goals" className="text-sm font-semibold text-primary-strong hover:text-primary-strong-hover">
              All goals
            </Link>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Start a challenge
            </Button>
          </div>
        }
      />

      {challengesQuery.isLoading ? (
        <div aria-hidden="true">
          <span role="status" className="sr-only">
            Loading challenges…
          </span>
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-52 rounded-lg" />
            <Skeleton className="h-52 rounded-lg" />
          </div>
        </div>
      ) : challengesQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <p className="text-sm text-danger-ink">{friendlyError(challengesQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void challengesQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : challenges.length === 0 ? (
        <EmptyState
          icon={Flag}
          title="No challenges yet"
          description="Pick something tiny and doable — two no-spend days, or ₹20 a day toward a goal. You can stop whenever you like."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Start your first challenge
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {active.length > 0 && (
            <section aria-labelledby="challenges-active-heading">
              <h2 id="challenges-active-heading" className="mb-3 text-lg font-bold text-ink">
                In progress
                <span className="tnum ml-2 text-sm font-semibold text-ink-muted">{active.length}</span>
              </h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {active.map((challenge) => (
                  <ChallengeCard
                    key={challenge.id}
                    challenge={challenge}
                    currency={currency}
                    goalName={challenge.goal_id ? (goalName.get(challenge.goal_id) ?? null) : null}
                    todayKey={todayKey}
                    onAbandon={() => setAbandonTarget(challenge)}
                  />
                ))}
              </div>
            </section>
          )}

          {finished.length > 0 && (
            <section aria-labelledby="challenges-finished-heading">
              <h2 id="challenges-finished-heading" className="mb-3 text-lg font-bold text-ink">
                Past challenges
                <span className="tnum ml-2 text-sm font-semibold text-ink-muted">{finished.length}</span>
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {finished.map((challenge) => (
                  <FinishedChallengeCard key={challenge.id} challenge={challenge} currency={currency} />
                ))}
              </div>
            </section>
          )}

          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Challenges track what you tell them through check-ins. Check-ins don&apos;t move money
              by themselves — move it into a goal yourself when you are ready. Stopping early has no
              penalty.
            </span>
          </p>
        </div>
      )}

      <CreateChallengeSheet open={createOpen} onClose={() => setCreateOpen(false)} currency={currency} />

      <ConfirmDialog
        open={abandonTarget !== null}
        onClose={() => setAbandonTarget(null)}
        title="End this challenge?"
        description="You can stop any time. There is no penalty and your check-ins stay in your history."
        confirmLabel="End challenge"
        cancelLabel="Keep going"
        loading={abandonMutation.isPending}
        onConfirm={() => void handleAbandon()}
      />
    </div>
  );
}

function ChallengeCard({
  challenge,
  currency,
  goalName,
  todayKey,
  onAbandon,
}: {
  challenge: ChallengeWithProgress;
  currency: string;
  goalName: string | null;
  todayKey: string;
  onAbandon: () => void;
}) {
  const target = toPaise(challenge.target_value);
  const progress = challenge.progressValue;
  const percent = challengeProgressPercent(progress, target);
  const withinWindow = isChallengeDayOpen(challenge.start_date, challenge.end_date);
  const daysLeft = challengeDaysLeft(challenge.end_date);
  const ended = !withinWindow && todayKey > challenge.end_date;

  return (
    <Card className="flex h-full flex-col">
      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words text-base font-bold text-ink">{challenge.title}</h3>
            {challenge.description && (
              <p className="mt-1 text-sm leading-relaxed text-ink-muted">{challenge.description}</p>
            )}
          </div>
          <span
            className={cn(
              'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
              ended ? 'bg-warning-soft text-warning-ink' : STATUS_BADGE.active,
            )}
          >
            {ended ? 'Window ended' : 'Active'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            {formatShortDate(challenge.start_date)} – {formatShortDate(challenge.end_date)}
          </span>
          {challenge.goal_id && (
            <span className="inline-flex items-center gap-1.5">
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              {goalName ? (
                <Link
                  to={`/app/goals/${challenge.goal_id}`}
                  className="font-semibold text-primary-strong hover:text-primary-strong-hover"
                >
                  {goalName}
                </Link>
              ) : (
                'Goal'
              )}
            </span>
          )}
          {!ended && daysLeft !== null && daysLeft >= 0 && (
            <span>
              {daysLeft === 0 ? 'Last day' : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`}
            </span>
          )}
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold text-ink">
              {formatChallengeValue(progress, challenge.unit, currency)}
              <span className="font-normal text-ink-muted">
                {' '}
                of {formatChallengeValue(target, challenge.unit, currency)}
              </span>
            </span>
            <span className="tnum text-xs font-semibold text-ink-muted">{percent}%</span>
          </div>
          <div
            className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={`${challenge.title} progress`}
          >
            <div
              className="h-full rounded-full bg-primary-strong transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        {withinWindow ? (
          <CheckinForm challenge={challenge} currency={currency} todayKey={todayKey} />
        ) : ended ? (
          <div className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-3 text-sm text-warning-ink">
            The challenge window is over. You can start a new one whenever you like.
          </div>
        ) : (
          <p className="rounded-md bg-surface-2 px-3.5 py-3 text-sm text-ink-muted">
            This challenge starts on {formatShortDate(challenge.start_date)}. Check-ins open then.
          </p>
        )}

        <div className="mt-auto flex justify-end pt-1">
          <Button variant="ghost" size="sm" onClick={onAbandon}>
            End challenge
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CheckinForm({
  challenge,
  currency,
  todayKey,
}: {
  challenge: ChallengeWithProgress;
  currency: string;
  todayKey: string;
}) {
  const checkinMutation = useCheckinChallenge();
  const todayCheckin = challenge.checkins.find((item) => item.checkin_date === todayKey);
  const [date, setDate] = useState(todayCheckin ? '' : todayKey);
  const [valueInput, setValueInput] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const maxDate = challenge.end_date < todayKey ? challenge.end_date : todayKey;
  const isMoney = challenge.unit === 'paise';

  const handleCheckin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!date) {
      setError('Pick the day you are checking in for.');
      return;
    }
    if (date < challenge.start_date || date > maxDate) {
      setError('Pick a day inside the challenge window, up to today.');
      return;
    }
    let value = 1n;
    if (isMoney) {
      const parsed = parseAmountToPaise(valueInput);
      if (!parsed.ok || parsed.paise <= 0n) {
        setError('Enter the amount you set aside today.');
        return;
      }
      value = parsed.paise;
    }
    try {
      const result = await checkinMutation.mutateAsync({
        challengeId: challenge.id,
        date,
        value,
        note: note.trim() || null,
      });
      if (result.challenge_status === 'completed') {
        toast.success(`Challenge complete: ${challenge.title}!`, {
          description: 'You hit your target — great consistency.',
        });
      } else {
        toast.success('Check-in saved');
      }
      setValueInput('');
      setNote('');
      setDate('');
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  return (
    <form onSubmit={handleCheckin} noValidate className="space-y-3 rounded-md border border-border bg-surface-2/40 p-3.5">
      {todayCheckin ? (
        <p className="flex items-center gap-1.5 text-xs font-medium text-success-ink">
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          Checked in for today:{' '}
          {formatChallengeValue(toPaise(todayCheckin.value), challenge.unit, currency)}
          {todayCheckin.note ? ` · ${todayCheckin.note}` : ''}
        </p>
      ) : (
        <p className="text-xs font-medium text-ink-muted">Check in for a day you showed up.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`checkin-date-${challenge.id}`} label="Day">
          {(aria) => (
            <Input
              id={`checkin-date-${challenge.id}`}
              type="date"
              value={date}
              min={challenge.start_date}
              max={maxDate}
              onChange={(event) => setDate(event.target.value)}
              {...aria}
            />
          )}
        </Field>
        {isMoney ? (
          <Field id={`checkin-value-${challenge.id}`} label="Amount saved">
            {(aria) => (
              <Input
                id={`checkin-value-${challenge.id}`}
                value={valueInput}
                onChange={(event) => setValueInput(event.target.value)}
                placeholder="e.g. 20"
                inputMode="decimal"
                autoComplete="off"
                {...aria}
              />
            )}
          </Field>
        ) : (
          <Field id={`checkin-note-${challenge.id}`} label="Note" optional>
            {(aria) => (
              <Input
                id={`checkin-note-${challenge.id}`}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="A word about today"
                maxLength={200}
                {...aria}
              />
            )}
          </Field>
        )}
      </div>

      {isMoney && (
        <Field id={`checkin-note-${challenge.id}`} label="Note" optional>
          {(aria) => (
            <Input
              id={`checkin-note-${challenge.id}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="A word about today"
              maxLength={200}
              {...aria}
            />
          )}
        </Field>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger-ink">
          {error}
        </p>
      )}

      <Button type="submit" size="sm" loading={checkinMutation.isPending}>
        <Check className="h-4 w-4" aria-hidden="true" />
        Check in
      </Button>
    </form>
  );
}

function FinishedChallengeCard({
  challenge,
  currency,
}: {
  challenge: ChallengeWithProgress;
  currency: string;
}) {
  const target = toPaise(challenge.target_value);
  const percent = challengeProgressPercent(challenge.progressValue, target);
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="break-words text-sm font-bold text-ink">{challenge.title}</h3>
        <span
          className={cn(
            'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
            STATUS_BADGE[challenge.status],
          )}
        >
          {challengeStatusLabel(challenge.status)}
        </span>
      </div>
      <p className="tnum mt-2 text-sm text-ink-muted">
        {formatChallengeValue(challenge.progressValue, challenge.unit, currency)} of{' '}
        {formatChallengeValue(target, challenge.unit, currency)}
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          className={cn(
            'h-full rounded-full',
            challenge.status === 'completed' ? 'bg-success-ink' : 'bg-ink-muted/40',
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        {formatShortDate(challenge.start_date)} – {formatShortDate(challenge.end_date)}
        {challenge.completed_at ? ` · Completed ${formatShortDate(challenge.completed_at)}` : ''}
      </p>
    </Card>
  );
}

function templateTargetInput(template: ChallengeTemplate): string {
  return template.unit === 'paise'
    ? paiseToInput(template.targetValue)
    : template.targetValue.toString();
}

function CreateChallengeSheet({
  open,
  onClose,
  currency,
}: {
  open: boolean;
  onClose: () => void;
  currency: string;
}) {
  if (!open) return null;
  return <CreateChallengeSheetContent onClose={onClose} currency={currency} />;
}

function CreateChallengeSheetContent({
  onClose,
  currency,
}: {
  onClose: () => void;
  currency: string;
}) {
  const { user } = useAuth();
  const goalsQuery = useGoals(user?.id, currency);
  const createMutation = useCreateChallenge();
  const activeGoals = (goalsQuery.data ?? []).filter((item) => item.goal.status === 'active');

  const firstTemplate = CHALLENGE_TEMPLATES[0]!;
  const [templateKey, setTemplateKey] = useState<string>(firstTemplate.key);
  const [title, setTitle] = useState(firstTemplate.title);
  const [description, setDescription] = useState(firstTemplate.description);
  const [unit, setUnit] = useState<ChallengeUnit>(firstTemplate.unit);
  const [targetInput, setTargetInput] = useState(templateTargetInput(firstTemplate));
  const [durationDays, setDurationDays] = useState(String(firstTemplate.durationDays));
  const [startDate, setStartDate] = useState(localIsoDate());
  const [goalId, setGoalId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const applyTemplate = (template: ChallengeTemplate) => {
    setTemplateKey(template.key);
    setTitle(template.title);
    setDescription(template.description);
    setUnit(template.unit);
    setTargetInput(templateTargetInput(template));
    setDurationDays(String(template.durationDays));
    setError(null);
  };

  const applyCustom = () => {
    setTemplateKey(CUSTOM_TEMPLATE_KEY);
    setTitle('');
    setDescription('');
    setUnit('days');
    setTargetInput('5');
    setDurationDays('7');
    setError(null);
  };

  const selectedGoalId = goalId || activeGoals[0]?.goal.id || '';
  const parsedDays = Number(durationDays);
  const startValid = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && isValid(parseISO(startDate));
  const endDate =
    startValid && Number.isInteger(parsedDays) && parsedDays >= 1
      ? format(addDays(parseISO(startDate), parsedDays - 1), 'yyyy-MM-dd')
      : '';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 1) {
      setError('Give this challenge a title.');
      return;
    }
    if (trimmedTitle.length > 80) {
      setError('Keep the title to 80 characters or fewer.');
      return;
    }
    if (description.trim().length > 400) {
      setError('Keep the description to 400 characters or fewer.');
      return;
    }
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
      setError('Choose a duration between 1 and 365 days.');
      return;
    }
    if (!startValid || !endDate) {
      setError('Pick a valid start date.');
      return;
    }

    let targetValue: string;
    if (unit === 'paise') {
      const parsed = parseAmountToPaise(targetInput);
      if (!parsed.ok || parsed.paise <= 0n) {
        setError('Enter a target amount greater than zero.');
        return;
      }
      if (!selectedGoalId) {
        setError('Money challenges need an active savings goal. Create one first.');
        return;
      }
      targetValue = parsed.paise.toString();
    } else {
      const parsedCount = Number(targetInput);
      if (!Number.isInteger(parsedCount) || parsedCount <= 0) {
        setError('Enter a whole-number target greater than zero.');
        return;
      }
      targetValue = String(parsedCount);
    }

    try {
      await createMutation.mutateAsync({
        template_key: templateKey,
        title: trimmedTitle,
        description: description.trim() || null,
        target_value: targetValue,
        unit,
        goal_id: unit === 'paise' ? selectedGoalId : null,
        start_date: startDate,
        end_date: endDate,
      });
      toast.success('Challenge started — go gently');
      onClose();
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  return (
    <Sheet
      open
      onClose={createMutation.isPending ? () => undefined : onClose}
      title="Start a challenge"
      description="Pick a template or make your own. Opt-in, private, and always abandonable."
      className="sm:max-w-lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium text-ink">Template</p>
          <div className="grid gap-2">
            {CHALLENGE_TEMPLATES.map((template) => {
              const selected = templateKey === template.key;
              return (
                <button
                  key={template.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => applyTemplate(template)}
                  className={cn(
                    'rounded-md border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-teal',
                    selected
                      ? 'border-primary-strong bg-primary-soft/60'
                      : 'border-border bg-surface-2/50 hover:bg-surface-2',
                  )}
                >
                  <span className="block text-sm font-semibold text-ink">{template.title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                    {template.description}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={templateKey === CUSTOM_TEMPLATE_KEY}
              onClick={applyCustom}
              className={cn(
                'rounded-md border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-teal',
                templateKey === CUSTOM_TEMPLATE_KEY
                  ? 'border-primary-strong bg-primary-soft/60 text-ink'
                  : 'border-border bg-surface-2/50 text-ink hover:bg-surface-2',
              )}
            >
              Custom challenge
            </button>
          </div>
        </div>

        <Field id="challenge-title" label="Title">
          {(aria) => (
            <Input
              id="challenge-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={80}
              autoComplete="off"
              {...aria}
            />
          )}
        </Field>

        <Field id="challenge-description" label="Description" optional>
          {(aria) => (
            <Textarea
              id="challenge-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Why this challenge feels doable right now"
              {...aria}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="challenge-unit" label="Measured in">
            {(aria) => (
              <Select
                id="challenge-unit"
                value={unit}
                onChange={(event) => setUnit(event.target.value as ChallengeUnit)}
                {...aria}
              >
                <option value="paise">Money saved</option>
                <option value="days">Days</option>
                <option value="count">Check-ins</option>
              </Select>
            )}
          </Field>
          <Field
            id="challenge-target"
            label={unit === 'paise' ? 'Target amount' : 'Target count'}
            hint={unit === 'paise' ? 'Total you want to set aside.' : `Measured in ${challengeUnitLabel(unit)}.`}
          >
            {(aria) => (
              <Input
                id="challenge-target"
                value={targetInput}
                onChange={(event) => setTargetInput(event.target.value)}
                inputMode={unit === 'paise' ? 'decimal' : 'numeric'}
                autoComplete="off"
                {...aria}
              />
            )}
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="challenge-start" label="Start date">
            {(aria) => (
              <Input
                id="challenge-start"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                {...aria}
              />
            )}
          </Field>
          <Field
            id="challenge-duration"
            label="Duration (days)"
            hint={endDate ? `Ends ${formatShortDate(endDate)}` : 'Choose 1 to 365 days.'}
          >
            {(aria) => (
              <Input
                id="challenge-duration"
                type="number"
                min={1}
                max={365}
                value={durationDays}
                onChange={(event) => setDurationDays(event.target.value)}
                {...aria}
              />
            )}
          </Field>
        </div>

        {unit === 'paise' && (
          <Field
            id="challenge-goal"
            label="Goal to link"
            hint={
              activeGoals.length === 0
                ? 'Money challenges need an active goal. Create one first.'
                : 'You can still move money into this goal manually.'
            }
          >
            {(aria) =>
              activeGoals.length === 0 ? (
                <Link
                  to="/app/goals/new"
                  onClick={onClose}
                  className="inline-flex text-sm font-semibold text-primary-strong hover:text-primary-strong-hover"
                >
                  Create a goal
                </Link>
              ) : (
                <Select
                  id="challenge-goal"
                  value={selectedGoalId}
                  onChange={(event) => setGoalId(event.target.value)}
                  {...aria}
                >
                  {activeGoals.map((item) => (
                    <option key={item.goal.id} value={item.goal.id}>
                      {item.goal.name} ({formatPaise(item.balancePaise, { currency })} of{' '}
                      {formatPaise(goalProgress(item.balancePaise, toPaise(item.goal.target_paise)).targetPaise, { currency })})
                    </option>
                  ))}
                </Select>
              )
            }
          </Field>
        )}

        {error && (
          <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={createMutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={createMutation.isPending}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Start challenge
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
