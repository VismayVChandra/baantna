import { zodResolver } from '@hookform/resolvers/zod';
import { MessageCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/Card';
import { Field } from '../../../components/ui/Field';
import { Textarea } from '../../../components/ui/Input';
import { friendlyError } from '../../../lib/errors';
import { formatDateTime, formatRelativeTime } from '../../spaces/format';
import type { SpaceMemberProfile } from '../../spaces/types';
import { expenseCommentSchema, type ExpenseCommentValues } from '../expenseSchemas';
import { memberLookup } from '../format';
import { useAddExpenseComment } from '../queries';
import type { ExpenseComment } from '../types';

export interface ExpenseCommentsProps {
  spaceId: string;
  expenseId: string;
  comments: ExpenseComment[];
  members: SpaceMemberProfile[];
  currentUserId: string;
  canComment: boolean;
  /** Why commenting is unavailable (archived space / past member). */
  pausedMessage?: string;
}

export function ExpenseComments({
  spaceId,
  expenseId,
  comments,
  members,
  currentUserId,
  canComment,
  pausedMessage = 'Only active members of this space can comment.',
}: ExpenseCommentsProps) {
  const memberById = useMemo(() => memberLookup(members), [members]);
  const addComment = useAddExpenseComment(spaceId, expenseId);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const inputId = `expense-comment-${expenseId}`;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ExpenseCommentValues>({
    resolver: zodResolver(expenseCommentSchema),
    defaultValues: { body: '' },
  });

  const submit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await addComment.mutateAsync({ expenseId, body: values.body.trim() });
      reset({ body: '' });
    } catch (err) {
      const message = friendlyError(err);
      setSubmitError(message);
      toast.error(message);
    }
  });

  const fieldError = errors.body?.message ?? submitError ?? undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-teal" aria-hidden="true" />
          Comments
          {comments.length > 0 && (
            <span className="tnum rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink-muted">
              {comments.length}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          A place to ask about the split, note who paid back whom, or clear up a mix-up.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {comments.length === 0 ? (
          <p className="text-sm leading-relaxed text-ink-muted">
            No comments yet. Add context for everyone so nothing gets lost in the group chat.
          </p>
        ) : (
          <ul className="space-y-4">
            {comments.map((comment) => {
              const profile = memberById.get(comment.user_id);
              const name = profile?.display_name ?? 'Member';
              const isYou = comment.user_id === currentUserId;
              return (
                <li key={comment.id} className="flex gap-3">
                  <Avatar
                    name={name}
                    src={profile?.avatar_url ?? null}
                    seed={comment.user_id}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-ink">
                        {name}
                        {isYou ? ' (you)' : ''}
                      </span>
                      <time
                        dateTime={comment.created_at}
                        title={formatDateTime(comment.created_at)}
                        className="text-xs text-ink-muted"
                      >
                        {formatRelativeTime(comment.created_at)}
                      </time>
                    </div>
                    <p className="mt-0.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                      {comment.body}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {canComment ? (
          <form
            onSubmit={(event) => void submit(event)}
            noValidate
            className="mt-5 border-t border-border pt-4"
          >
            <Field id={inputId} label="Add a comment" error={fieldError}>
              {(aria) => (
                <Textarea
                  id={inputId}
                  rows={2}
                  maxLength={500}
                  placeholder="Ask a question or add context…"
                  invalid={Boolean(fieldError)}
                  {...aria}
                  {...register('body', { onChange: () => setSubmitError(null) })}
                />
              )}
            </Field>
            <div className="mt-3 flex justify-end">
              <Button type="submit" variant="secondary" loading={addComment.isPending}>
                Post comment
              </Button>
            </div>
          </form>
        ) : (
          <p className="mt-5 border-t border-border pt-4 text-xs leading-relaxed text-ink-muted">
            {pausedMessage}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
