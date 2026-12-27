import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { requireSupabase, supabase } from '../../lib/supabase';
import { uploadSpaceCover } from './coverUpload';
import type {
  InvitationInput,
  MemberRole,
  SpaceDetail,
  SpaceInput,
  SpaceInvitation,
  SpaceListItem,
  SpaceMemberProfile,
  SpaceRow,
  SpaceSummary,
  TripDetails,
} from './types';

/** Query keys: `['spaces', ...]` for lists, `['space', id, ...]` for one space. */
export const spaceKeys = {
  all: ['spaces'] as const,
  list: (userId: string) => ['spaces', 'list', userId] as const,
  detail: (spaceId: string) => ['space', spaceId] as const,
  members: (spaceId: string) => ['space', spaceId, 'members'] as const,
  invitations: (spaceId: string) => ['space', spaceId, 'invitations'] as const,
};

const SPACE_COLUMNS =
  'id, name, type, description, cover_image_url, currency, status, created_by, archived_at, created_at, updated_at';
const SUMMARY_COLUMNS = 'space_id, active_member_count, total_spent_paise, expense_count, last_expense_at';
const TRIP_COLUMNS = 'space_id, destination, start_date, end_date, budget_paise';
const MEMBER_COLUMNS = 'space_id, user_id, display_name, avatar_url, role, status';
const INVITATION_COLUMNS =
  'id, space_id, code, token, created_by, expires_at, max_uses, used_count, revoked_at, created_at';

const ROLE_ORDER: Record<MemberRole, number> = { owner: 0, admin: 1, member: 2 };

function invalidateSpace(queryClient: QueryClient, spaceId: string) {
  void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
  void queryClient.invalidateQueries({ queryKey: spaceKeys.detail(spaceId) });
}

/** All spaces the signed-in user is an active member of, newest activity first. */
export function useSpaces(userId: string | undefined) {
  return useQuery({
    queryKey: spaceKeys.list(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<SpaceListItem[]> => {
      const client = requireSupabase();
      const [spacesRes, summariesRes, tripsRes, membershipsRes] = await Promise.all([
        client.from('spaces').select(SPACE_COLUMNS),
        client.from('space_summaries').select(SUMMARY_COLUMNS),
        client.from('trip_details').select(TRIP_COLUMNS),
        client
          .from('space_members')
          .select('space_id, role, status')
          .eq('user_id', userId ?? '')
          .eq('status', 'active'),
      ]);
      if (spacesRes.error) throw spacesRes.error;
      if (summariesRes.error) throw summariesRes.error;
      if (tripsRes.error) throw tripsRes.error;
      if (membershipsRes.error) throw membershipsRes.error;

      const summaries = new Map(
        ((summariesRes.data ?? []) as SpaceSummary[]).map((row) => [row.space_id, row]),
      );
      const trips = new Map(
        ((tripsRes.data ?? []) as TripDetails[]).map((row) => [row.space_id, row]),
      );
      const roles = new Map(
        ((membershipsRes.data ?? []) as { space_id: string; role: MemberRole }[]).map((row) => [
          row.space_id,
          row.role,
        ]),
      );

      const items: SpaceListItem[] = [];
      for (const row of (spacesRes.data ?? []) as SpaceRow[]) {
        const myRole = roles.get(row.id) ?? null;
        if (!myRole) continue; // left or removed: history stays readable but not listed
        items.push({
          space: row,
          summary: summaries.get(row.id) ?? null,
          trip: trips.get(row.id) ?? null,
          myRole,
        });
      }
      const activity = (item: SpaceListItem) =>
        new Date(item.summary?.last_expense_at ?? item.space.updated_at).getTime();
      return items.sort((a, b) => activity(b) - activity(a));
    },
  });
}

/** One space + summary + trip details. Resolves to null when missing or not visible. */
export function useSpace(spaceId: string | undefined, userId: string | undefined) {
  return useQuery({
    queryKey: spaceKeys.detail(spaceId ?? 'none'),
    enabled: Boolean(spaceId && userId && supabase),
    queryFn: async (): Promise<SpaceDetail | null> => {
      const client = requireSupabase();
      const [spaceRes, summaryRes, tripRes, roleRes] = await Promise.all([
        client.from('spaces').select(SPACE_COLUMNS).eq('id', spaceId).maybeSingle(),
        client.from('space_summaries').select(SUMMARY_COLUMNS).eq('space_id', spaceId).maybeSingle(),
        client.from('trip_details').select(TRIP_COLUMNS).eq('space_id', spaceId).maybeSingle(),
        client
          .from('space_members')
          .select('role')
          .eq('space_id', spaceId)
          .eq('user_id', userId ?? '')
          .eq('status', 'active')
          .maybeSingle(),
      ]);
      if (spaceRes.error) throw spaceRes.error;
      if (summaryRes.error) throw summaryRes.error;
      if (tripRes.error) throw tripRes.error;
      if (roleRes.error) throw roleRes.error;
      if (!spaceRes.data) return null;
      return {
        space: spaceRes.data as SpaceRow,
        summary: (summaryRes.data as SpaceSummary | null) ?? null,
        trip: (tripRes.data as TripDetails | null) ?? null,
        myRole: ((roleRes.data as { role: MemberRole } | null)?.role ?? null) as MemberRole | null,
      };
    },
  });
}

/** Members of a space with display names/avatars from the space_member_profiles view. */
export function useSpaceMembers(spaceId: string | undefined) {
  return useQuery({
    queryKey: spaceKeys.members(spaceId ?? 'none'),
    enabled: Boolean(spaceId && supabase),
    queryFn: async (): Promise<SpaceMemberProfile[]> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('space_member_profiles')
        .select(MEMBER_COLUMNS)
        .eq('space_id', spaceId);
      if (error) throw error;
      const rows = (data ?? []) as SpaceMemberProfile[];
      return rows.sort((a, b) => {
        if ((a.status === 'active') !== (b.status === 'active')) return a.status === 'active' ? -1 : 1;
        if (a.role !== b.role) return ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
        return a.display_name.localeCompare(b.display_name);
      });
    },
  });
}

/** Invitations for a space. RLS only returns rows to owners/admins. */
export function useSpaceInvitations(spaceId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: spaceKeys.invitations(spaceId ?? 'none'),
    enabled: Boolean(spaceId && supabase && enabled),
    queryFn: async (): Promise<SpaceInvitation[]> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('space_invitations')
        .select(INVITATION_COLUMNS)
        .eq('space_id', spaceId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SpaceInvitation[];
    },
  });
}

export interface CreateSpaceVariables {
  input: SpaceInput;
  /** Optional cover chosen during creation; uploaded once the new space id exists. */
  coverFile?: File | null;
}

export interface CreateSpaceOutcome {
  space: SpaceRow;
  /** True when the space was created but the deferred cover upload/save failed. */
  coverFailed: boolean;
}

export function useCreateSpace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ input, coverFile }: CreateSpaceVariables): Promise<CreateSpaceOutcome> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_space', {
        p_name: input.name,
        p_type: input.type,
        p_description: input.description,
        p_trip: input.trip,
        p_currency: input.currency,
        p_cover_image_url: input.cover_image_url,
      });
      if (error) throw error;
      const space = data as SpaceRow;
      if (!coverFile) return { space, coverFailed: false };
      try {
        const url = await uploadSpaceCover(space.id, coverFile);
        const { data: updated, error: updateError } = await client.rpc('update_space', {
          p_space_id: space.id,
          p_cover_image_url: url,
        });
        if (updateError) throw updateError;
        return { space: (updated as SpaceRow) ?? { ...space, cover_image_url: url }, coverFailed: false };
      } catch {
        return { space, coverFailed: true };
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
    },
  });
}

export function useUpdateSpace(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SpaceInput): Promise<SpaceRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_space', {
        p_space_id: spaceId,
        p_name: input.name,
        p_description: input.description ?? '',
        p_clear_description: input.description === null,
        p_currency: input.currency,
        p_trip: input.trip,
        p_cover_image_url: input.cover_image_url,
      });
      if (error) throw error;
      return data as SpaceRow;
    },
    onSuccess: () => invalidateSpace(queryClient, spaceId),
  });
}

export function useSetSpaceArchived(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (archived: boolean): Promise<SpaceRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('set_space_archived', {
        p_space_id: spaceId,
        p_archived: archived,
      });
      if (error) throw error;
      return data as SpaceRow;
    },
    onSuccess: () => invalidateSpace(queryClient, spaceId),
  });
}

export function useCreateInvitation(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: InvitationInput): Promise<SpaceInvitation> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_invitation', {
        p_space_id: spaceId,
        p_expires_in_days: input.expiresInDays,
        p_max_uses: input.maxUses,
        p_revoke_existing: input.revokeExisting,
      });
      if (error) throw error;
      return data as SpaceInvitation;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.invitations(spaceId) });
    },
  });
}

export function useRevokeInvitation(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (invitationId: string): Promise<SpaceInvitation> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('revoke_invitation', {
        p_invitation_id: invitationId,
      });
      if (error) throw error;
      return data as SpaceInvitation;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.invitations(spaceId) });
    },
  });
}

export function useLeaveSpace(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const client = requireSupabase();
      const { error } = await client.rpc('leave_space', { p_space_id: spaceId });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
      queryClient.removeQueries({ queryKey: spaceKeys.detail(spaceId) });
    },
  });
}

export function useRemoveMember(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const client = requireSupabase();
      const { error } = await client.rpc('remove_member', {
        p_space_id: spaceId,
        p_user_id: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => invalidateSpace(queryClient, spaceId),
  });
}

export function useSetMemberRole(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: 'admin' | 'member' }) => {
      const client = requireSupabase();
      const { error } = await client.rpc('set_member_role', {
        p_space_id: spaceId,
        p_user_id: userId,
        p_role: role,
      });
      if (error) throw error;
    },
    onSuccess: () => invalidateSpace(queryClient, spaceId),
  });
}

export function useTransferOwnership(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newOwnerId: string) => {
      const client = requireSupabase();
      const { error } = await client.rpc('transfer_ownership', {
        p_space_id: spaceId,
        p_new_owner_id: newOwnerId,
      });
      if (error) throw error;
    },
    onSuccess: () => invalidateSpace(queryClient, spaceId),
  });
}
