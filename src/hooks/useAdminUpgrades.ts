import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { isAdminEmail } from '../auth/admin';
import { rpc } from '../lib/api';

export interface UpgradeCount {
  signups: number;
  /** Opened checkout within the window. */
  checkout: number;
  /** Paid within the window. */
  paid: number;
}

export interface UpgradeMonth extends UpgradeCount {
  /** `YYYY-MM` sign-up month (UTC). */
  cohort: string;
  /** Accounts old enough for the window to have passed. */
  matured: number;
  paidEver: number;
}

/** The paid-conversion goal (`admin.upgrades`, functions/_shared/rpc/upgrades.ts). */
export interface AdminUpgrades {
  target: number;
  windowDays: number;
  cohortDays: number;
  rolling: UpgradeCount & { from: string; to: string };
  months: UpgradeMonth[];
  payingNow: number;
  paidEver: number;
  payers: { cohort: string; daysToPay: number; source: 'stripe' | 'apple' }[];
}

export function useAdminUpgrades() {
  const { user } = useAuth();
  const admin = !!user && isAdminEmail(user.email);
  return useQuery({
    queryKey: ['admin', 'upgrades', user?.id],
    enabled: admin,
    staleTime: 60_000,
    retry: false,
    queryFn: () => rpc<AdminUpgrades>('admin.upgrades'),
  });
}
