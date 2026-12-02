import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { isAdminEmail } from '../auth/admin';
import { rpc } from '../lib/api';
import type { SignupChannelsReport } from '../lib/signupChannel';

/** Funnel segments of the `admin.outreachLeads` RPC (functions/_shared/rpc/admin.ts). */
export type OutreachSegment =
  | 'demo_only'
  | 'signed_up_not_connected'
  | 'connected_no_games'
  | 'synced_never_trained'
  | 'contacted';

export const OUTREACH_SEGMENTS: OutreachSegment[] = [
  'demo_only',
  'signed_up_not_connected',
  'connected_no_games',
  'synced_never_trained',
  'contacted',
];

export interface OutreachLead {
  /** `lichess:<handle>` / `chesscom:<handle>` / `user:<uuid>` (lower-case handle). */
  leadKey: string;
  /** 'lichess' | 'chesscom' | 'user' (no handle). */
  platform: string | null;
  username: string | null;
  email: string | null;
  since: string | null;
  lastSeen: string | null;
  attempts: number | null;
  blunders: number | null;
  contactedAt: string | null;
  note: string | null;
  signedUp: boolean;
  trainedSinceContact: boolean;
  /** Set when the lead can't be messaged (`lead_unreachable`); left out of the counts, listed last. */
  unreachableAt: string | null;
  unreachableReason: UnreachableReason | null;
}

/** `lichess_closed`: Lichess said the player doesn't accept new messages; `manual`: marked by hand. */
export type UnreachableReason = 'lichess_closed' | 'manual';

export interface OutreachLeads {
  segment: OutreachSegment;
  /** Uncontacted count per segment, plus the total under `contacted`. */
  counts: Partial<Record<OutreachSegment, number>>;
  rows: OutreachLead[];
}

export interface LandingCtaRow {
  type: 'cta_click' | 'lead_return';
  source: string;
  events: number;
  visitors: number;
}

function useIsAdmin() {
  const { user } = useAuth();
  return { user, admin: !!user && isAdminEmail(user.email) };
}

export function useOutreachLeads(segment: OutreachSegment) {
  const { user, admin } = useIsAdmin();
  return useQuery({
    queryKey: ['admin', 'outreach', user?.id, segment],
    enabled: admin,
    staleTime: 60_000,
    // Keep the previous tab's payload (its counts) while the next one loads.
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<OutreachLeads> => {
      const j = ((await rpc('admin.outreachLeads', { segment })) ?? {}) as any;
      return {
        segment,
        counts: (j.counts ?? {}) as OutreachLeads['counts'],
        rows: Array.isArray(j.rows) ? (j.rows as OutreachLead[]) : [],
      };
    },
  });
}

/** Mark (or, with `undo`, unmark) a lead as messaged. */
export function useMarkContacted() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      leadKey: string;
      segment: OutreachSegment;
      note?: string;
      undo?: boolean;
    }) => {
      if (input.undo) await rpc('admin.unmarkContacted', { leadKey: input.leadKey });
      else await rpc('admin.markContacted', { leadKey: input.leadKey, segment: input.segment, note: input.note ?? '' });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin', 'outreach'] }),
  });
}

/** Mark (or, with `undo`, unmark) a lead as one that can't be messaged. */
export function useMarkUnreachable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { leadKey: string; undo?: boolean }) => {
      await rpc(input.undo ? 'admin.unmarkUnreachable' : 'admin.markUnreachable', { leadKey: input.leadKey });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin', 'outreach'] }),
  });
}

/**
 * Send one message to a Lichess lead through the Lichess API from the admin's
 * own account (`admin.sendLichessMessage`); the server marks the lead
 * contacted. One click per message, never a batch.
 */
export function useSendLichessMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { leadKey: string; segment: OutreachSegment; text: string; note?: string }) => {
      await rpc('admin.sendLichessMessage', {
        leadKey: input.leadKey,
        segment: input.segment,
        text: input.text,
        note: input.note ?? '',
      });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin', 'outreach'] }),
  });
}

/** Landing CTA clicks + win-back returns per source (last `days`). */
export function useLandingCtas(days = 30) {
  const { user, admin } = useIsAdmin();
  return useQuery({
    queryKey: ['admin', 'landingCtas', user?.id, days],
    enabled: admin,
    staleTime: 60_000,
    queryFn: async (): Promise<LandingCtaRow[]> => {
      return (await rpc<LandingCtaRow[] | null>('admin.landingCtas', { days })) ?? [];
    },
  });
}

/** Sign-ups by channel over the last `days` (0 = all time). */
export function useSignupChannels(days: number) {
  const { user, admin } = useIsAdmin();
  return useQuery({
    queryKey: ['admin', 'signupChannels', user?.id, days],
    enabled: admin,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<SignupChannelsReport | null> =>
      rpc<SignupChannelsReport | null>('admin.signupChannels', { days }),
  });
}
