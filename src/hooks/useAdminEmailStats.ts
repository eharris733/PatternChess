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
export interface AdminEmailHoldout {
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
