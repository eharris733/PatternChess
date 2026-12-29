import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { isAdminEmail } from '../auth/admin';
import { rpc } from '../lib/api';

export interface AdminEmailKind {
  /** A notifier Worker email kind (welcome, ready, streak_at_risk, daily_plan, weekly_report, winback, …). */
  kind: string;
  /** Sent in the last 30 days (holdout rows excluded). */
  sent: number;
  /** Of those, the user trained within 24h of the send. */
  returned: number;
  /** Sends with at least one tracked click (email v2; absent from older RPC builds). */
  clicked?: number;
  /** Total tracked clicks. */
  clicks?: number;
  /** clicked / sent, null when nothing was sent. */
  clickRate?: number | null;
  /** Distinct players mailed this kind (absent from older RPC builds). */
  people?: number;
  /** Of those, players who trained within 24h of one of these emails. */
  peopleReturned?: number;
  /** peopleReturned / people; null for sign-up emails (welcome), whose "return" is the first session. */
  peopleReturnRate?: number | null;
}

/** Players mailed vs players held back (the holdout group is a stable slice of players). */
export interface PeopleLift {
  treatedPeople: number;
  treatedPeopleReturned: number;
  treatedPeopleRate: number | null;
  heldPeople: number;
  heldPeopleReturned: number;
  heldPeopleRate: number | null;
  /** treatedPeopleRate − heldPeopleRate; null until at least 20 players were held back. */
  lift: number | null;
  /** 95% margin on the lift. */
  liftMargin: number | null;
}

/** One copy variant ('daily_plan:s3.o1.c2', workers/notifier/src/copy/variants.ts). */
export interface AdminEmailVariant {
  kind: string;
  variant: string;
  sent: number;
  returned: number;
  clicked: number;
  clickRate: number | null;
  returnRate: number | null;
}

/** A reminder kind's holdout comparison: players who got it vs held-out players who would have. */
export interface AdminEmailHoldout extends Partial<PeopleLift> {
  kind: string;
  treated: number;
  treatedReturned: number;
  treatedReturnRate: number | null;
  held: number;
  heldReturned: number;
  heldReturnRate: number | null;
}

export interface ReturnRateGroup {
  /** Accounts at least a week old. */
  accounts: number;
  /** Of those, trained in the last 7 days. */
  trained: number;
}

export interface AdminEmailStats {
  optedIn: number;
  /** Opted in with an address we can send to. */
  reachable: number;
  /** No address at all (Lichess sign-ins that never added one). */
  noAddress: number;
  prompted: number;
  confirmPending: number;
  unsubscribed30d: number;
  returnRate: { reachable: ReturnRateGroup; other: ReturnRateGroup };
  kinds: AdminEmailKind[];
  /** Email v2: per copy variant (absent from older RPC builds). */
  variants?: AdminEmailVariant[];
  /** Email v2: holdout vs treated return rates for reminder kinds. */
  holdout?: AdminEmailHoldout[];
  /** Every reminder kind with a holdout, pooled by player (null before any holdout row). */
  allReminders?: PeopleLift | null;
  /** Email v2: clicks per tracked link within each kind (absent from older RPC builds). */
  links?: AdminEmailLink[];
}

/** One tracked link of one kind (email_clicks.link, the Worker's LinkKey: train, drill, plan, …). */
export interface AdminEmailLink {
  kind: string;
  link: string;
  /** Every click, repeats included. */
  clicks: number;
  /** Distinct emails with at least one click on it. */
  sends: number;
}

/** Email reach, unsubscribes and send → return rates (`admin.emailStats` RPC, functions/_shared/rpc/admin.ts). */
export function useAdminEmailStats() {
  const { user } = useAuth();
  const admin = !!user && isAdminEmail(user.email);
  return useQuery({
    queryKey: ['admin', 'emailStats', user?.id],
    enabled: admin,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<AdminEmailStats> => {
      return rpc<AdminEmailStats>('admin.emailStats');
    },
  });
}
