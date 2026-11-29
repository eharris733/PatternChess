import { useState } from 'react';
import clsx from 'clsx';
import { useSignupChannels } from '../../hooks/useOutreach';
import { SIGNUP_CHANNEL_LABEL } from '../../lib/signupChannel';

const WINDOWS = [
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
  { days: 0, label: 'All' },
] as const;

const pct = (n: number, total: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : '–');

/** Where sign-ups came from (first-visit UTM tags / referrer, invites). Admin-only. */
export function SignupChannelsCard() {
  const [days, setDays] = useState<number>(30);
  const { data, isError } = useSignupChannels(days);
  // An error or an RPC this deploy doesn't have (null) hides the card instead of breaking /analytics.
  if (isError || data === null) return null;

  return (
    <section className="card flex flex-col gap-3" data-testid="signup-channels-card">
      <header className="flex items-center justify-between gap-3">
        <span className="label">Sign-ups by channel</span>
        <div className="flex gap-1" role="tablist" aria-label="Window">
          {WINDOWS.map((w) => (
            <button
              key={w.days}
              type="button"
              role="tab"
              aria-selected={days === w.days}
              onClick={() => setDays(w.days)}
              className={clsx(
                'font-mono text-xs px-2 py-1 border-2 border-text-primary',
                days === w.days ? 'bg-text-primary text-bg' : 'text-text-primary',
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
      </header>

      {!data ? (
        <p className="text-sm">Loading…</p>
      ) : data.total === 0 ? (
        <p className="text-sm">No sign-ups in this window.</p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-mono">{data.total}</span> sign-ups
          </p>
          <div className="flex flex-col divide-y-2 divide-text-primary/10">
            {data.channels.map((c) => (
              <div key={c.channel} className="flex items-center gap-3 py-2 first:pt-0 text-sm">
                <span className="w-40 shrink-0 truncate">{SIGNUP_CHANNEL_LABEL[c.channel] ?? c.channel}</span>
                <span className="flex-1 h-2 bg-text-primary/10" aria-hidden>
                  <span
                    className={clsx('block h-full', c.channel === 'unknown' ? 'bg-text-primary/40' : 'bg-accent')}
                    style={{ width: `${(c.count / data.total) * 100}%` }}
                  />
                </span>
                <span className="w-10 text-right font-mono tabular-nums">{c.count}</span>
                <span className="w-10 text-right font-mono tabular-nums">{pct(c.count, data.total)}</span>
              </div>
            ))}
          </div>

          {data.otherSites.length > 0 && (
            <p className="text-sm">
              <span className="font-semibold">Other sites:</span>{' '}
              {data.otherSites.map((o) => `${o.host} (${o.count})`).join(', ')}
            </p>
          )}

          {data.landingPaths.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="label">
                First page · {data.withLandingPath} of {data.total} recorded
              </span>
              <p className="text-sm font-mono">
                {data.landingPaths.slice(0, 8).map((p) => `${p.path} (${p.count})`).join(' · ')}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
