import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { friendlyError } from '../../lib/errors';
import { SpaceForm } from './components/SpaceForm';
import { useCreateSpace } from './queries';
import { buildSpaceInput, spaceFormDefaults, type SpaceFormValues } from './spaceSchemas';

export default function CreateSpacePage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const createSpace = useCreateSpace();
  const [pendingCover, setPendingCover] = useState<File | null>(null);

  const defaults = spaceFormDefaults({
    name: '',
    type: 'friends',
    currency: profile?.currency ?? 'INR',
    description: null,
  });

  const handleSubmit = async (values: SpaceFormValues): Promise<boolean> => {
    try {
      const { space: created, coverFailed } = await createSpace.mutateAsync({
        input: buildSpaceInput(values),
        coverFile: pendingCover,
      });
      if (coverFailed) {
        toast.warning(
          `${created.name} is ready, but the cover image did not upload. Add it later from space settings.`,
        );
      } else {
        toast.success(`${created.name} is ready — invite your people next`);
      }
      navigate(`/app/spaces/${created.id}`, { replace: true });
      return true;
    } catch (err) {
      toast.error(friendlyError(err));
      return false;
    }
  };

  return (
    <div className="max-w-2xl">
      <Link
        to="/app/spaces"
        className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All spaces
      </Link>
      <PageHeader
        title="Create a space"
        description="A shared tab for a trip, your flat or a night out. You can invite people once it exists."
      />

      <Card>
        <CardHeader>
          <CardTitle>Space details</CardTitle>
          <CardDescription>
            You&apos;ll be the owner. Only the name and kind of space are required.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SpaceForm
            mode="create"
            defaultValues={defaults}
            pendingCoverFile={pendingCover}
            onPendingCoverChange={setPendingCover}
            submitLabel="Create space"
            onSubmit={handleSubmit}
            onCancel={() => navigate('/app/spaces')}
          />
        </CardContent>
      </Card>

      <p className="mt-4 px-1 text-xs leading-relaxed text-ink-muted">
        Currency is picked now so every expense and balance in this space stays consistent. You can
        change it until the first financial activity is recorded.
      </p>
    </div>
  );
}
