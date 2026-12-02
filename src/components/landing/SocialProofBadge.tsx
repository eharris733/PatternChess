import { useRisingNumber } from '../../hooks/useRisingNumber';
import { LANDING_STATS_SNAPSHOT, useLandingStats } from '../../hooks/useLandingStats';
import { useT } from '../../i18n/useT';

// en-US for English (stable prerendered HTML); the visitor's language otherwise.
const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string): Intl.NumberFormat {
  const tag = locale === 'en' ? 'en-US' : locale;
  let f = formats.get(tag);
  if (!f) {
    f = new Intl.NumberFormat(tag);
    formats.set(tag, f);
  }
  return f;
}

/**
 * Social-proof stat card: global positions-reviewed and ELO-gained totals
 * across all accounts, framed in the same bordered-card language as the rest
 * of the landing page. Renders the build-time snapshot's real numbers on first
 * paint (so they are in the prerendered HTML and never pop into the layout or
 * count up from 0), then glides up to the live numbers when the RPC resolves.
 * The live numbers never replace the snapshot with a lower value
 * (`displayLandingStats`), an RPC error keeps the snapshot, and a shown number
 * never goes down (`useRisingNumber`).
 */
export function SocialProofBadge() {
  const t = useT();
  const { data: live } = useLandingStats();

  // Fall back to the build-time snapshot rather than unmounting: once this
  // card has been laid out, removing it would shift everything below it.
  const data = live ?? LANDING_STATS_SNAPSHOT;
  if (data.positionsReviewed <= 0 && data.eloGained <= 0) return null;

  return (
    <section className="border-b-2 border-text-primary">
      <div className="max-w-6xl mx-auto px-6 py-12 lg:py-16">
        <div className="border-2 border-text-primary bg-surface">
          <div className="flex items-center gap-2.5 border-b-2 border-text-primary px-5 py-3">
            <span className="h-2 w-2 rounded-full bg-gold-dark" aria-hidden />
            <span className="font-mono uppercase text-[10px] tracking-[0.18em] text-text-secondary">
              {t('social.across')}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-text-primary">
            <Stat target={data.positionsReviewed} label={t('social.reviewed')} testId="social-reviewed" />
            <Stat target={data.eloGained} label={t('social.elo')} prefix="+" accent testId="social-elo" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Stat({
  target,
  label,
  prefix = '',
  accent = false,
  testId,
}: {
  target: number;
  label: string;
  prefix?: string;
  accent?: boolean;
  testId?: string;
}) {
  const value = useRisingNumber(target);
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-8 lg:py-10 text-center">
      <div
        data-testid={testId}
        className={
          'font-mono tracking-tight text-4xl sm:text-5xl leading-none tabular-nums ' +
          (accent ? 'text-gold-dark' : 'text-text-primary')
        }
      >
        {prefix}
        {numberFormat(t.locale).format(value)}
      </div>
      <div className="font-mono uppercase text-[11px] tracking-[0.12em] text-text-secondary">
        {label}
      </div>
    </div>
  );
}
