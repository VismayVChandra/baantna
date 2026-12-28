import {
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  HandCoins,
  Info,
  PiggyBank,
  ShoppingBag,
  Sparkles,
  Target,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Field } from '../../components/ui/Field';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { friendlyError } from '../../lib/errors';
import { formatPaise, parseAmountToPaise } from '../../lib/finance/money';
import { cn } from '../../lib/utils';
import { GoalProgressRing } from '../goals/components/GoalProgressRing';
import { goalProgress, paiseToInput } from '../goals/format';
import { useGoals } from '../goals/queries';
import { defaultCategoryFor } from '../money/categories';
import {
  useCreatePersonalTransaction,
  usePersonalCategories,
  useWalletBalance,
} from '../money/queries';
import {
  formatShortDate,
  newDecisionKey,
  wishlistPhase,
} from './format';
import { useRecordSpendingDecision, useWishlist } from './queries';
import type { DecisionAction, SpendingDecisionPayload } from './types';

const CHOICES: Array<{
  key: DecisionAction;
  label: string;
  hint: string;
  icon: typeof ShoppingBag;
  tile: string;
}> = [
  {
    key: 'spent',
    label: "I'll spend it",
    hint: 'Go ahead — optionally log it',
    icon: ShoppingBag,
    tile: 'bg-primary-soft text-primary-strong',
  },
  {
    key: 'redirected_full',
    label: 'Redirect it all',
    hint: 'Move the full amount into a goal',
    icon: PiggyBank,
    tile: 'bg-success-soft text-success-ink',
  },
  {
    key: 'redirected_partial',
    label: 'Redirect part of it',
    hint: 'Save some now, spend the rest',
    icon: HandCoins,
    tile: 'bg-teal-soft text-link',
  },
  {
    key: 'skipped',
    label: 'Skip it',
    hint: 'No transfer, no purchase',
    icon: Ban,
    tile: 'bg-warning-soft text-warning-ink',
  },
];

interface ResultState {
  action: DecisionAction;
  amountPaise: bigint;
  redirectedPaise: bigint;
  goalId: string | null;
  goalName: string | null;
  loggedExpense: boolean;
  completedGoal: boolean;
}

/** Spend With Purpose: pause before a purchase and choose what to do with the money. */
export default function SpendWithPurposePage() {
  const [searchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const goalsQuery = useGoals(user?.id, currency);
  const wishlistQuery = useWishlist(user?.id);
  const walletQuery = useWalletBalance(user?.id, currency);
  const categoriesQuery = usePersonalCategories(user?.id);
  const recordMutation = useRecordSpendingDecision();
  const createTxMutation = useCreatePersonalTransaction();

  const wishlistId = searchParams.get('wishlist') ?? '';
  const initialAmount = searchParams.get('amount') ?? '';
  const initialGoal = searchParams.get('goal') ?? '';

  const [amountInput, setAmountInput] = useState(initialAmount);
  const [note, setNote] = useState('');
  const [choice, setChoice] = useState<DecisionAction | null>(null);
  const [goalId, setGoalId] = useState(initialGoal);
  const [partialInput, setPartialInput] = useState('');
  const [logExpense, setLogExpense] = useState(true);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [result, setResult] = useState<ResultState | null>(null);

  const allGoals = useMemo(() => goalsQuery.data ?? [], [goalsQuery.data]);
  const activeGoals = useMemo(
    () => allGoals.filter((item) => item.goal.status === 'active'),
    [allGoals],
  );
  const selectedGoalId = goalId || activeGoals[0]?.goal.id || '';
  const selectedGoal = allGoals.find((item) => item.goal.id === selectedGoalId) ?? null;
  const walletBalance = walletQuery.data ?? 0n;

  const wishlistItem = useMemo(
    () => (wishlistQuery.data ?? []).find((item) => item.id === wishlistId) ?? null,
    [wishlistQuery.data, wishlistId],
  );
  const wishlistActive =
    wishlistItem !== null &&
    wishlistPhase(wishlistItem) !== 'purchased' &&
    wishlistPhase(wishlistItem) !== 'removed';

  const parsedAmount = useMemo(() => parseAmountToPaise(amountInput), [amountInput]);
  const amountPaise = parsedAmount.ok ? parsedAmount.paise : null;
  const parsedPartial = useMemo(() => parseAmountToPaise(partialInput), [partialInput]);
  const partialPaise = parsedPartial.ok ? parsedPartial.paise : null;

  const redirectPaise = useMemo(() => {
    if (choice === 'redirected_full') return amountPaise ?? 0n;
    if (choice === 'redirected_partial') {
      if (!partialPaise || partialPaise <= 0n) return 0n;
      if (amountPaise && partialPaise >= amountPaise) return 0n;
      return partialPaise;
    }
    return 0n;
  }, [choice, amountPaise, partialPaise]);

  const goalProgressPreview = useMemo(() => {
    if (!selectedGoal) return null;
    const target = BigInt(selectedGoal.goal.target_paise as string | number);
    const before = goalProgress(selectedGoal.balancePaise, target);
    const after = goalProgress(selectedGoal.balancePaise + redirectPaise, target);
    return { before, after };
  }, [selectedGoal, redirectPaise]);

  const willCompleteGoal =
    selectedGoal?.goal.status === 'active' &&
    goalProgressPreview !== null &&
    redirectPaise > 0n &&
    goalProgressPreview.before.percent < 100 &&
    goalProgressPreview.after.percent >= 100;

  const busy = recordMutation.isPending || createTxMutation.isPending;

  const resetForAnother = () => {
    setResult(null);
    setAmountInput('');
    setNote('');
    setChoice(null);
    setPartialInput('');
    setLogExpense(true);
    setFieldError(null);
    setServerError(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldError(null);
    setServerError(null);

    if (!parsedAmount.ok) {
      setFieldError(parsedAmount.code === 'empty' ? 'Enter the amount you are about to spend.' : parsedAmount.message);
      return;
    }
    if (parsedAmount.paise <= 0n) {
      setFieldError('Enter an amount greater than zero.');
      return;
    }
    if (!choice) {
      setFieldError('Pick one of the four choices.');
      return;
    }
    if (choice === 'redirected_partial') {
      if (!parsedPartial.ok || partialPaise === null || partialPaise <= 0n) {
        setFieldError('Enter the portion you want to redirect.');
        return;
      }
      if (partialPaise >= parsedAmount.paise) {
        setFieldError('The redirected portion must be less than the full amount.');
        return;
      }
    }
    const redirectAmount = choice === 'redirected_full' ? parsedAmount.paise : choice === 'redirected_partial' ? (partialPaise ?? 0n) : 0n;
    if (redirectAmount > 0n) {
      if (!selectedGoalId) {
        setFieldError('Choose a goal to redirect this money into.');
        return;
      }
      if (!walletQuery.isLoading && redirectAmount > walletBalance) {
        setFieldError(
          `That is more than your available balance of ${formatPaise(walletBalance, { currency })}.`,
        );
        return;
      }
    }
    const trimmedNote = note.trim();
    if (trimmedNote.length > 300) {
      setFieldError('Keep the note to 300 characters or fewer.');
      return;
    }

    const payload: SpendingDecisionPayload = {
      amount_paise: parsedAmount.paise.toString(),
      action: choice,
      avoided_paise: choice === 'skipped' ? parsedAmount.paise.toString() : '0',
      note: trimmedNote || null,
    };
    if (redirectAmount > 0n) {
      payload.goal_id = selectedGoalId;
      payload.redirected_paise = redirectAmount.toString();
    }
    if (wishlistActive && wishlistItem) payload.wishlist_item_id = wishlistItem.id;

    let loggedExpense = false;
    try {
      await recordMutation.mutateAsync(payload);
    } catch (err) {
      setServerError(friendlyError(err));
      return;
    }

    if (choice === 'spent' && logExpense) {
      const category = defaultCategoryFor(categoriesQuery.data ?? [], 'expense');
      const title = (trimmedNote || wishlistItem?.name || 'Spending decision').trim().slice(0, 120);
      try {
        await createTxMutation.mutateAsync({
          type: 'expense',
          amount_paise: parsedAmount.paise.toString(),
          title,
          category_id: category?.id,
          tag: null,
          idempotency_key: newDecisionKey(),
        });
        loggedExpense = true;
      } catch (err) {
        toast.error(`Decision saved, but the expense could not be logged: ${friendlyError(err)}`);
      }
    }

    if (choice === 'redirected_full' || choice === 'redirected_partial') {
      toast.success(
        willCompleteGoal
          ? `Goal reached: ${selectedGoal?.goal.name ?? 'your goal'}!`
          : `${formatPaise(redirectAmount, { currency })} moved to ${selectedGoal?.goal.name ?? 'your goal'}`,
      );
    } else if (choice === 'spent') {
      toast.success('Recorded — enjoy it');
    } else {
      toast.success('Recorded — no money left your wallet');
    }

    setResult({
      action: choice,
      amountPaise: parsedAmount.paise,
      redirectedPaise: redirectAmount,
      goalId: redirectAmount > 0n ? selectedGoalId : null,
      goalName: redirectAmount > 0n ? (selectedGoal?.goal.name ?? null) : null,
      loggedExpense,
      completedGoal: willCompleteGoal && redirectAmount > 0n,
    });
  };

  if (result) {
    return (
      <div>
        <PageHeader
          title="Spend with purpose"
          eyebrow="Goals & purpose"
          description="A small pause between wanting something and paying for it."
        />
        <Card className="mx-auto max-w-xl">
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success-ink">
              {result.redirectedPaise > 0n ? (
                <PiggyBank className="h-7 w-7" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              )}
            </span>
            <div>
              <h2 className="text-xl font-bold text-ink">Decision recorded</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                {result.action === 'spent' &&
                  `${formatPaise(result.amountPaise, { currency })} marked as spent.${
                    result.loggedExpense ? ' It was also added to My Money.' : ''
                  }`}
                {result.action === 'redirected_full' &&
                  `${formatPaise(result.redirectedPaise, { currency })} moved into ${
                    result.goalName ?? 'your goal'
                  }.`}
                {result.action === 'redirected_partial' &&
                  `${formatPaise(result.redirectedPaise, { currency })} moved into ${
                    result.goalName ?? 'your goal'
                  }; the rest was left for spending.`}
                {result.action === 'skipped' &&
                  `You skipped the purchase. ${formatPaise(result.amountPaise, { currency })} stayed in your available balance — it was not transferred, so it is not counted as saved.`}
              </p>
              {result.completedGoal && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-success-ink">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Goal reached!
                </p>
              )}
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {result.action === 'skipped' && result.amountPaise > 0n && (
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setAmountInput(paiseToInput(result.amountPaise));
                    setNote('');
                    setPartialInput('');
                    setChoice('redirected_full');
                    setLogExpense(true);
                    setFieldError(null);
                    setServerError(null);
                  }}
                  className="inline-flex h-11 items-center gap-2 rounded-md bg-success-soft px-4 text-sm font-semibold text-success-ink transition-colors hover:bg-success/20 focus-visible:outline-2 focus-visible:outline-teal"
                >
                  <PiggyBank className="h-4 w-4" aria-hidden="true" />
                  Redirect it to a goal after all
                </button>
              )}
              {result.action === 'skipped' && (
                <Link
                  to="/app/goals/wishlist"
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-teal"
                >
                  Wishlist
                </Link>
              )}
              {result.goalId && (
                <Link
                  to={`/app/goals/${result.goalId}`}
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-teal"
                >
                  <Target className="h-4 w-4" aria-hidden="true" />
                  View goal
                </Link>
              )}
              <Button onClick={resetForAnother}>
                Make another decision
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Spend with purpose"
        eyebrow="Goals & purpose"
        description="About to buy something? Enter the amount and choose what feels right. No choice is wrong — nothing here shames you."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/goals/wishlist" className="text-sm font-semibold text-primary-strong hover:text-primary-strong-hover">
              Wishlist
            </Link>
            <Link to="/app/goals" className="text-sm font-semibold text-primary-strong hover:text-primary-strong-hover">
              All goals
            </Link>
          </div>
        }
      />

      <form onSubmit={handleSubmit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          {wishlistItem && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary-strong/20 bg-primary-soft/60 px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="font-semibold text-ink">Deciding on: {wishlistItem.name}</span>
                {!wishlistActive && (
                  <span className="ml-2 text-xs text-ink-muted">
                    (already {wishlistItem.status})
                  </span>
                )}
              </span>
              <Link
                to="/app/goals/wishlist"
                className="inline-flex items-center gap-1 rounded-sm text-xs font-semibold text-primary-strong hover:text-primary-strong-hover focus-visible:outline-2 focus-visible:outline-teal"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Wishlist
              </Link>
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>1. What are you about to spend?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field
                id="purpose-amount"
                label="Amount"
                hint="The full price you are considering, in your currency."
              >
                {(aria) => (
                  <Input
                    id="purpose-amount"
                    value={amountInput}
                    onChange={(event) => {
                      setAmountInput(event.target.value);
                      setFieldError(null);
                    }}
                    placeholder="e.g. 1499"
                    inputMode="decimal"
                    autoComplete="off"
                    invalid={Boolean(fieldError) && amountPaise === null}
                    {...aria}
                  />
                )}
              </Field>
              <Field
                id="purpose-note"
                label="What is it?"
                hint="Optional — shown in your decision history. Also used as the title if you log an expense."
                optional
              >
                {(aria) => (
                  <Textarea
                    id="purpose-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="e.g. Impulse sneakers I saw online"
                    invalid={note.trim().length > 300}
                    {...aria}
                  />
                )}
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. Choose what feels right</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div role="radiogroup" aria-label="What to do with this money" className="grid gap-2.5 sm:grid-cols-2">
                {CHOICES.map((option) => {
                  const selected = choice === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setChoice(option.key);
                        setFieldError(null);
                      }}
                      className={cn(
                        'flex items-start gap-3 rounded-md border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                        selected
                          ? 'border-primary-strong bg-primary-soft/60'
                          : 'border-border bg-surface hover:bg-surface-2',
                      )}
                    >
                      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md', option.tile)}>
                        <option.icon className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">{option.label}</span>
                        <span className="block text-xs leading-relaxed text-ink-muted">{option.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {(choice === 'redirected_full' || choice === 'redirected_partial') && (
                <div className="space-y-4 rounded-md border border-border bg-surface-2/40 p-4">
                  {activeGoals.length === 0 ? (
                    <div className="text-sm text-ink-muted">
                      <p>You do not have an active goal yet. Create one first, then come back to redirect.</p>
                      <Link
                        to="/app/goals/new"
                        className="mt-2 inline-flex text-sm font-semibold text-primary-strong hover:text-primary-strong-hover"
                      >
                        Create a goal
                      </Link>
                    </div>
                  ) : (
                    <Field id="purpose-goal" label="Goal to fund">
                      {(aria) => (
                        <Select
                          id="purpose-goal"
                          value={selectedGoalId}
                          onChange={(event) => setGoalId(event.target.value)}
                          {...aria}
                        >
                          {activeGoals.map((item) => (
                            <option key={item.goal.id} value={item.goal.id}>
                              {item.goal.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}

                  {choice === 'redirected_partial' && (
                    <Field
                      id="purpose-partial"
                      label="Portion to redirect"
                      hint={
                        amountPaise !== null
                          ? `Less than ${formatPaise(amountPaise, { currency })}. The rest is left for spending.`
                          : 'Enter the full amount above first.'
                      }
                    >
                      {(aria) => (
                        <Input
                          id="purpose-partial"
                          value={partialInput}
                          onChange={(event) => {
                            setPartialInput(event.target.value);
                            setFieldError(null);
                          }}
                          placeholder="e.g. 500"
                          inputMode="decimal"
                          autoComplete="off"
                          invalid={Boolean(fieldError) && choice === 'redirected_partial'}
                          {...aria}
                        />
                      )}
                    </Field>
                  )}
                </div>
              )}

              {choice === 'spent' && (
                <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface-2/40 p-3.5">
                  <input
                    type="checkbox"
                    checked={logExpense}
                    onChange={(event) => setLogExpense(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--primary-strong)]"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-ink">
                      Also log it as a personal expense
                    </span>
                    <span className="block text-xs leading-relaxed text-ink-muted">
                      Creates an untagged expense in My Money when you save this decision.
                    </span>
                  </span>
                </label>
              )}

              {fieldError && (
                <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">
                  {fieldError}
                </p>
              )}
              {serverError && (
                <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink">
                  {serverError}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="lg:sticky lg:top-6">
            <CardHeader>
              <CardTitle className="text-base">Preview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {goalProgressPreview && selectedGoal && redirectPaise > 0n ? (
                <div className="flex items-center justify-center gap-4">
                  <div className="text-center">
                    <GoalProgressRing percent={goalProgressPreview.before.percent} size={92} strokeWidth={8} />
                    <p className="mt-1 text-[11px] font-medium text-ink-muted">Before</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                  <div className="text-center">
                    <GoalProgressRing percent={goalProgressPreview.after.percent} size={92} strokeWidth={8} />
                    <p className="mt-1 text-[11px] font-medium text-ink-muted">After</p>
                  </div>
                </div>
              ) : null}

              {choice === null && (
                <p className="text-sm leading-relaxed text-ink-muted">
                  Enter an amount and pick a choice to see what will happen.
                </p>
              )}

              {choice === 'spent' && (
                <p className="text-sm leading-relaxed text-ink-muted">
                  {amountPaise !== null && amountPaise > 0n
                    ? `${formatPaise(amountPaise, { currency })} will be marked as spent.${
                        logExpense ? ' It will also reduce your available balance as a personal expense.' : ' No ledger entry is created.'
                      }`
                    : 'Enter an amount to see how it will be recorded.'}
                </p>
              )}

              {(choice === 'redirected_full' || choice === 'redirected_partial') && (
                <>
                  {selectedGoal && goalProgressPreview && redirectPaise > 0n ? (
                    <dl className="space-y-2 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-ink-muted">Redirecting</dt>
                        <dd className="tnum font-semibold text-ink">
                          {formatPaise(redirectPaise, { currency })}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-ink-muted">Goal</dt>
                        <dd className="truncate font-semibold text-ink">{selectedGoal.goal.name}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-ink-muted">Progress</dt>
                        <dd className="tnum font-semibold text-ink">
                          {goalProgressPreview.before.percent.toFixed(
                            Number.isInteger(goalProgressPreview.before.percent) ? 0 : 1,
                          )}
                          % →{' '}
                          {goalProgressPreview.after.percent.toFixed(
                            Number.isInteger(goalProgressPreview.after.percent) ? 0 : 1,
                          )}
                          %
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-ink-muted">Still to go</dt>
                        <dd className="tnum font-semibold text-ink">
                          {formatPaise(goalProgressPreview.after.remainingPaise, { currency })}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-sm leading-relaxed text-ink-muted">
                      {amountPaise === null || amountPaise <= 0n
                        ? 'Enter an amount first.'
                        : choice === 'redirected_partial' && redirectPaise <= 0n
                          ? 'Enter the portion you want to redirect.'
                          : 'Choose a goal to see the before and after.'}
                    </p>
                  )}
                  {willCompleteGoal && (
                    <p className="flex items-center gap-1.5 rounded-md bg-success-soft px-3 py-2 text-sm font-semibold text-success-ink">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      This reaches your goal!
                    </p>
                  )}
                </>
              )}

              {choice === 'skipped' && (
                <div className="space-y-2 text-sm leading-relaxed text-ink-muted">
                  <p className="font-semibold text-ink">
                    {amountPaise !== null && amountPaise > 0n
                      ? `${formatPaise(amountPaise, { currency })} stays in your available balance.`
                      : 'No money leaves your wallet.'}
                  </p>
                  <p className="flex items-start gap-1.5 text-xs">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Skipping creates no ledger entry. The avoided amount is tracked separately from
                      money actually moved into goals — it is not counted as savings.
                    </span>
                  </p>
                </div>
              )}

              {redirectPaise > 0n && (
                <div className="rounded-md bg-surface-2 px-3 py-2 text-xs text-ink-muted">
                  Available balance:{' '}
                  <span className="tnum font-semibold text-ink">
                    {walletQuery.isLoading ? '…' : formatPaise(walletBalance, { currency })}
                  </span>
                  {!walletQuery.isLoading && redirectPaise > walletBalance && (
                    <p className="mt-1 text-danger-ink">Not enough available balance for this redirect.</p>
                  )}
                </div>
              )}

              {wishlistItem && wishlistActive && (
                <p className="text-xs leading-relaxed text-ink-muted">
                  Saving this decision also updates{' '}
                  <span className="font-semibold text-ink">{wishlistItem.name}</span> on your wishlist
                  {wishlistItem.purchase_deadline
                    ? ` (buy-before date ${formatShortDate(wishlistItem.purchase_deadline)})`
                    : ''}
                  .
                </p>
              )}

              <Button
                type="submit"
                fullWidth
                loading={busy}
                disabled={activeGoals.length === 0 && (choice === 'redirected_full' || choice === 'redirected_partial')}
              >
                {choice === 'spent'
                  ? 'Record as spent'
                  : choice === 'skipped'
                    ? 'Skip without transferring'
                    : choice === 'redirected_full'
                      ? 'Redirect the full amount'
                      : choice === 'redirected_partial'
                        ? 'Redirect that portion'
                        : 'Record decision'}
              </Button>
              <p className="text-center text-[11px] leading-relaxed text-ink-muted">
                Deciding to spend is completely fine. This is a pause, not a rule.
              </p>
            </CardContent>
          </Card>
        </aside>
      </form>
    </div>
  );
}
