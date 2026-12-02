import {
  useAdminEmailStats,
  type AdminEmailHoldout,
  type AdminEmailLink,
  type AdminEmailVariant,
  type ReturnRateGroup,
} from '../../hooks/useAdminEmailStats';

const KIND_LABEL: Record<string, string> = {
  welcome: 'Welcome',
  ready: 'Day-1 "ready"',
  streak_at_risk: 'Streak at risk',
  daily_plan: 'Daily plan',
  weekly_report: 'Weekly report',
  winback: 'Win-back',
  milestone: 'Milestone',
  streak_saved: 'Streak saved',
  lesson_open: 'Lesson open',
};

function pct(g: ReturnRateGroup): string {
  return g.accounts > 0 ? `${Math.round((g.trained / g.accounts) * 100)}%` : '–';
}

function share(rate: number | null | undefined): string {
  return rate == null ? '–' : `${Math.round(rate * 100)}%`;
}

const TH = 'text-xs font-semibold text-text-primary pb-2';

/** Per-variant clicks and returns, sorted by kind then sends. */
function VariantTable({ variants }: { variants: AdminEmailVariant[] }) {
  const rows = [...variants].sort((a, b) => a.kind.localeCompare(b.kind) || b.sent - a.sent);
  return (
    <table className="w-full text-sm tabular-nums" data-testid="email-variants">
      <thead>
        <tr>
          <th className={`${TH} text-left`}>Variant</th>
          <th className={`${TH} text-right`}>Sent</th>
          <th className={`${TH} text-right`}>Clicked</th>
          <th className={`${TH} text-right`}>Returned</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((v) => (
          <tr key={`${v.kind}|${v.variant}`} className="border-t border-text-primary/10">
            <td className="py-1.5 font-mono text-xs break-all">{v.variant}</td>
            <td className="py-1.5 text-right font-mono">{v.sent}</td>
            <td className="py-1.5 text-right font-mono">{share(v.clickRate)}</td>
            <td className="py-1.5 text-right font-mono">{share(v.returnRate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Clicks per tracked link within each kind (which part of an email people use). */
function LinkTable({ links }: { links: AdminEmailLink[] }) {
  return (
    <table className="w-full text-sm tabular-nums" data-testid="email-links">
      <thead>
        <tr>
          <th className={`${TH} text-left`}>Link</th>
          <th className={`${TH} text-right`}>Emails</th>
          <th className={`${TH} text-right`}>Clicks</th>
        </tr>
      </thead>
      <tbody>
        {links.map((l) => (
          <tr key={`${l.kind}|${l.link}`} className="border-t border-text-primary/10">
            <td className="py-1.5">
              {KIND_LABEL[l.kind] ?? l.kind} <span className="font-mono text-xs">{l.link}</span>
            </td>
            <td className="py-1.5 text-right font-mono">{l.sends}</td>
            <td className="py-1.5 text-right font-mono">{l.clicks}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Email reach and whether sends bring people back. Admin-only. */
export function EmailStatsCard() {
  const { data } = useAdminEmailStats();
  // A shape we don't recognise (an older RPC definition) hides the card instead of breaking /analytics.
  if (!data?.returnRate?.reachable || !data.returnRate.other || !Array.isArray(data.kinds)) return null;
  const { reachable, other } = data.returnRate;
  const holdout = new Map<string, AdminEmailHoldout>((data.holdout ?? []).map((h) => [h.kind, h]));
  const hasClicks = data.kinds.some((k) => k.clicked !== undefined);
  const variants = data.variants ?? [];

  return (
    <section className="card flex flex-col gap-3" data-testid="email-stats-card">
      <header className="flex items-baseline justify-between gap-3">
        <span className="label">Emails</span>
        <span className="text-text-secondary text-xs">last 30 days · returned = trained within 24h</span>
      </header>
      <p className="text-sm">
        <span className="font-mono">{data.reachable}</span> reachable ·{' '}
        <span className="font-mono">{data.optedIn}</span> opted in ·{' '}
        <span className="font-mono">{data.noAddress}</span> with no address
        {data.confirmPending > 0 && (
          <>
            {' '}· <span className="font-mono">{data.confirmPending}</span> awaiting confirmation
          </>
        )}
        {' '}· <span className="font-mono">{data.unsubscribed30d}</span> unsubscribed
      </p>
      <p className="text-sm">
        Trained in the last 7 days (accounts a week or older): reachable{' '}
        <span className="font-mono">{pct(reachable)}</span> ({reachable.trained}/{reachable.accounts}) vs everyone else{' '}
        <span className="font-mono">{pct(other)}</span> ({other.trained}/{other.accounts})
      </p>
      {data.kinds.length > 0 && (
        <table className="w-full text-sm tabular-nums" data-testid="email-kinds">
          <thead>
            <tr>
              <th className={`${TH} text-left`}>Email</th>
              <th className={`${TH} text-right`}>Sent</th>
              {hasClicks && <th className={`${TH} text-right`}>Clicked</th>}
              <th className={`${TH} text-right`}>Returned</th>
              {holdout.size > 0 && <th className={`${TH} text-right`}>Holdout returned</th>}
            </tr>
          </thead>
          <tbody>
            {data.kinds.map((k) => {
              const h = holdout.get(k.kind);
              return (
                <tr key={k.kind} className="border-t border-text-primary/10">
                  <td className="py-1.5">{KIND_LABEL[k.kind] ?? k.kind}</td>
                  <td className="py-1.5 text-right font-mono">{k.sent}</td>
                  {hasClicks && <td className="py-1.5 text-right font-mono">{share(k.clickRate)}</td>}
                  <td className="py-1.5 text-right font-mono">
                    {k.returned}
                    {k.sent > 0 && <span> ({Math.round((k.returned / k.sent) * 100)}%)</span>}
                  </td>
                  {holdout.size > 0 && (
                    <td className="py-1.5 text-right font-mono">
                      {h ? `${share(h.heldReturnRate)} of ${h.held}` : '–'}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {variants.length > 0 && <VariantTable variants={variants} />}
      {(data.links ?? []).length > 0 && <LinkTable links={data.links ?? []} />}
    </section>
  );
}
