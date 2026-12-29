import {
  useAdminEmailStats,
  type AdminEmailHoldout,
  type AdminEmailLink,
  type AdminEmailVariant,
  type PeopleLift,
} from '../../hooks/useAdminEmailStats';

/** Matches MIN_HELD_PEOPLE in functions/_shared/rpc/admin.ts. */
const MIN_HELD_PEOPLE = 20;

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

function share(rate: number | null | undefined): string {
  return rate == null ? '–' : `${Math.round(rate * 100)}%`;
}

/** A difference of two shares in percentage points, signed. */
function points(diff: number): string {
  const n = Math.round(diff * 100);
  return n > 0 ? `+${n}` : String(n);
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

/** Mailed vs held-back players, pooled or for one kind. */
function LiftLine({ lift }: { lift: PeopleLift }) {
  const mailed = `${share(lift.treatedPeopleRate)} (${lift.treatedPeopleReturned} of ${lift.treatedPeople})`;
  const held = `${share(lift.heldPeopleRate)} (${lift.heldPeopleReturned} of ${lift.heldPeople})`;
  return (
    <p className="text-sm" data-testid="email-lift">
      Came back within a day: mailed <span className="font-mono">{mailed}</span> · held back{' '}
      <span className="font-mono">{held}</span> ·{' '}
      {lift.lift === null ? (
        <span>too few held back to tell ({lift.heldPeople} of {MIN_HELD_PEOPLE} needed)</span>
      ) : (
        <span className="font-mono" data-testid="email-lift-value">
          {points(lift.lift)} pts ± {Math.round((lift.liftMargin ?? 0) * 100)}
        </span>
      )}
    </p>
  );
}

/** Email reach and whether reminders bring players back. Admin-only. */
export function EmailStatsCard() {
  const { data } = useAdminEmailStats();
  // A shape we don't recognise (an older RPC definition) hides the card instead of breaking /analytics.
  if (!data || !Array.isArray(data.kinds)) return null;
  const holdout = new Map<string, AdminEmailHoldout>((data.holdout ?? []).map((h) => [h.kind, h]));
  const hasClicks = data.kinds.some((k) => k.clicked !== undefined);
  const hasPeople = data.kinds.some((k) => k.people !== undefined);
  const variants = data.variants ?? [];
  const kinds = [...data.kinds].sort((a, b) => (b.people ?? b.sent) - (a.people ?? a.sent));

  return (
    <section className="card flex flex-col gap-3" data-testid="email-stats-card">
      <header className="flex items-baseline justify-between gap-3">
        <span className="label">Emails</span>
        <span className="text-text-secondary text-xs">last 30 days · came back = trained within 24h</span>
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
      {data.allReminders && (
        <div className="flex flex-col gap-1">
          <span className="label">Do reminders bring players back?</span>
          <LiftLine lift={data.allReminders} />
        </div>
      )}
      {kinds.length > 0 && (
        <table className="w-full text-sm tabular-nums" data-testid="email-kinds">
          <thead>
            <tr>
              <th className={`${TH} text-left`}>Email</th>
              {hasPeople && <th className={`${TH} text-right`}>Players</th>}
              <th className={`${TH} text-right`}>Sent</th>
              {hasClicks && <th className={`${TH} text-right`}>Clicked</th>}
              <th className={`${TH} text-right`}>Came back</th>
              {holdout.size > 0 && <th className={`${TH} text-right`}>Held back</th>}
            </tr>
          </thead>
          <tbody>
            {kinds.map((k) => {
              const h = holdout.get(k.kind);
              return (
                <tr key={k.kind} className="border-t border-text-primary/10">
                  <td className="py-1.5">{KIND_LABEL[k.kind] ?? k.kind}</td>
                  {hasPeople && <td className="py-1.5 text-right font-mono">{k.people ?? '–'}</td>}
                  <td className="py-1.5 text-right font-mono">{k.sent}</td>
                  {hasClicks && <td className="py-1.5 text-right font-mono">{share(k.clickRate)}</td>}
                  <td className="py-1.5 text-right font-mono">
                    {hasPeople ? (
                      k.peopleReturnRate == null ? (
                        <span title="Sent at sign-up: the next session is the first one">–</span>
                      ) : (
                        `${share(k.peopleReturnRate)} (${k.peopleReturned})`
                      )
                    ) : (
                      <>
                        {k.returned}
                        {k.sent > 0 && <span> ({Math.round((k.returned / k.sent) * 100)}%)</span>}
                      </>
                    )}
                  </td>
                  {holdout.size > 0 && (
                    <td className="py-1.5 text-right font-mono">
                      {!h
                        ? '–'
                        : h.heldPeople !== undefined
                          ? `${share(h.heldPeopleRate)} of ${h.heldPeople}`
                          : `${share(h.heldReturnRate)} of ${h.held}`}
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
