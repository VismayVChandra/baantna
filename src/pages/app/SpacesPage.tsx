import { SpacesIllustration } from '../../components/illustrations/Illustrations';
import { PageHeader } from '../../components/ui/PageHeader';
import { UpNextCard } from '../../components/ui/UpNextCard';

const POINTS = [
  'Split equally, by exact amounts, percentages, shares or itemized lines with charges',
  'Record one payer or several — every contribution tracked exactly',
  'Derived balances with a calm, minimal settle-up plan',
  'Receiver-confirmed settlements: pending claims never move balances',
];

export default function SpacesPage() {
  return (
    <>
      <PageHeader
        title="Shared Spaces"
        description="Trips, roommates and dinners — split bills fairly and settle without awkwardness."
      />
      <div className="max-w-4xl">
        <UpNextCard
          illustration={<SpacesIllustration />}
          heading="Shared tabs are being wired up"
          lead="Trip spaces, invitations and the split engine are already built and tested on the server. The expense feed, balances and settle-up screens arrive next."
          points={POINTS}
          footnote="Got an invite link or code? Open it and you'll join the space right away."
        />
      </div>
    </>
  );
}
