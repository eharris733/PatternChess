import clsx from 'clsx';
import { useAdminUpgrades, type AdminUpgrades } from '../../hooks/useAdminUpgrades';

const POSTHOG_DASHBOARD = 'https://us.posthog.com/project/779455/dashboard/2537292';
const TH = 'text-xs font-semibold text-text-primary pb-2';

const pct = (n: number, of: number) => (of > 0 ? `${((n / of) * 100).toFixed(1)}%` : '–');

function monthLabel(cohort: string): string {
  return new Date(`${cohort}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** How many more payers the rolling cohort needs to reach the target. */
function shortfall(data: AdminUpgrades): number {
  return Math.max(0, Math.ceil(data.rolling.signups * data.target) - data.rolling.paid);
}

/**
 * The paid-conversion goal: new accounts paying within 14 days of sign-up,
 * against the 4% target, from Stripe + App Store data in D1. Paywall views
 * and the funnel steps before checkout live in PostHog. Admin-only.
 */
export function UpgradeCard() {
  const { data, isError, error } = useAdminUpgrades();
  if (isError) {
    return (
      <section className="card">
        <p className="text-incorrect text-sm">
          Couldn't load upgrades: {(error as Error)?.message ?? 'unknown error'}
        </p>
      </section>
    );
  }
  if (!data?.rolling || !Array.isArray(data.months)) return null;
  const { rolling } = data;
  const rate = rolling.signups > 0 ? rolling.paid / rolling.signups : null;
  const onTarget = rate !== null && rate >= data.target;
  const need = shortfall(data);

  return (
    <section className="card flex flex-col gap-4" data-testid="upgrade-card">
      <header className="flex items-baseline justify-between gap-3">
        <span className="label">Upgrades</span>
        <a href={POSTHOG_DASHBOARD} target="_blank" rel="noreferrer" className="text-xs underline">
          Funnel in PostHog
        </a>
      </header>

      <div className="flex flex-col gap-1">
        <span className="text-sm">
          Paid within {data.windowDays} days of sign-up · sign-ups {rolling.from} to {rolling.to}
        </span>
        <div className="flex items-baseline gap-3 flex-wrap">
          <span
            className={clsx('font-mono text-3xl tabular-nums', onTarget ? 'text-correct' : 'text-incorrect')}
            data-testid="upgrade-rate"
          >
            {pct(rolling.paid, rolling.signups)}
          </span>
          <span className="font-mono text-sm tabular-nums">
            {rolling.paid} of {rolling.signups} · target {Math.round(data.target * 100)}%
          </span>
        </div>
        <span className="text-sm">
          {onTarget
            ? 'On target.'
            : `${need} more ${need === 1 ? 'payer' : 'payers'} in this cohort would reach it.`}{' '}
          Opened checkout: <span className="font-mono">{rolling.checkout}</span> (
          {pct(rolling.checkout, rolling.signups)}) · paying now:{' '}
          <span className="font-mono">{data.payingNow}</span> · ever paid:{' '}
          <span className="font-mono">{data.paidEver}</span>
        </span>
      </div>

      <table className="w-full text-sm tabular-nums" data-testid="upgrade-months">
        <thead>
          <tr>
            <th className={`${TH} text-left`}>Sign-up month</th>
            <th className={`${TH} text-right`}>Sign-ups</th>
            <th className={`${TH} text-right`}>Checkout ≤{data.windowDays}d</th>
            <th className={`${TH} text-right`}>Paid ≤{data.windowDays}d</th>
            <th className={`${TH} text-right`}>Paid ever</th>
          </tr>
        </thead>
        <tbody>
          {data.months.map((m) => (
            <tr key={m.cohort} className="border-t border-text-primary/10">
              <td className="py-1.5">{monthLabel(m.cohort)}</td>
              <td className="py-1.5 text-right font-mono">{m.signups}</td>
              <td className="py-1.5 text-right font-mono">
                {m.checkout} <span>({pct(m.checkout, m.matured)})</span>
              </td>
              <td className="py-1.5 text-right font-mono">
                {m.paid} <span>({pct(m.paid, m.matured)})</span>
              </td>
              <td className="py-1.5 text-right font-mono">{m.paidEver}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {data.payers.length > 0 && (
        <p className="text-sm" data-testid="upgrade-payers">
          Days from sign-up to paying:{' '}
          <span className="font-mono">
            {data.payers.map((p) => `${p.daysToPay}${p.source === 'apple' ? ' (iOS)' : ''}`).join(', ')}
          </span>
        </p>
      )}
    </section>
  );
}
