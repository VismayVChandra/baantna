import { Link } from 'react-router-dom';
import { WalletIllustration } from '../../components/illustrations/Illustrations';
import { PageHeader } from '../../components/ui/PageHeader';
import { UpNextCard } from '../../components/ui/UpNextCard';
import { buttonVariants } from '../../components/ui/button-variants';

const POINTS = [
  'Add income and log personal expenses in ₹, with your own custom categories',
  'See your available balance kept apart from money tucked into goals',
  'Your share of shared bills folds in automatically — no double counting',
  'Refunds that make you whole, never fake income',
];

export default function MoneyPage() {
  return (
    <>
      <PageHeader
        title="My Money"
        description="A true picture of what you have, what you spent, and what you're owed."
      />
      <div className="max-w-4xl">
        <UpNextCard
          illustration={<WalletIllustration />}
          heading="Your wallet dashboard is on its way"
          lead="The ledger underneath is already live: wallets, income, expenses, refunds and goal balances are tracked to the paisa. The screens to drive it arrive in the next phase."
          points={POINTS}
          footnote="Illustration only — no numbers are shown until your real ledger is wired in."
          action={
            <Link to="/app/settings" className={buttonVariants({ variant: 'secondary' })}>
              Set your currency &amp; timezone
            </Link>
          }
        />
      </div>
    </>
  );
}
