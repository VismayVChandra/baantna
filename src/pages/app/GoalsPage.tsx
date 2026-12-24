import { GoalsIllustration } from '../../components/illustrations/Illustrations';
import { PageHeader } from '../../components/ui/PageHeader';
import { UpNextCard } from '../../components/ui/UpNextCard';

const POINTS = [
  'Contribute from your available balance and withdraw when life happens',
  'Completed goals celebrate quietly and archive cleanly',
  'A wishlist with a cooling-off pause — ready to decide, never nagged',
  'Spend With Purpose: buy it, redirect all or part, or skip it — all options are fine',
];

export default function GoalsPage() {
  return (
    <>
      <PageHeader
        title="Goals"
        description="Put money aside for what matters — and pause before the impulse buy."
      />
      <div className="max-w-4xl">
        <UpNextCard
          illustration={<GoalsIllustration />}
          heading="Goals that gently keep you honest"
          lead="Savings goals, wishlist cooling-off and opt-in challenges already live in the ledger. The goal cards, contribution sheet and Spend With Purpose pause screen are next."
          points={POINTS}
          footnote="Illustration only. Your goal balances will appear here once the screens land."
        />
      </div>
    </>
  );
}
