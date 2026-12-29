import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { PixelKnight } from '../journey/pixels';
import { CoinIcon } from '../icons/CoinIcon';
import { useBaronOffers } from '../../hooks/useBaronOffers';
import { useSupporter } from '../../hooks/useSupporter';
import { FOUNDER_SEATS } from '../../lib/baronOffers';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

/** The Baron-only legendaries (src/lib/equipment.ts, crown squares): what a Baron's knight can wear. */
const BARON_LOADOUT = ['crown-helm', 'radiant-plate', 'flameblade', 'board-shield', 'flame-cloak', 'radiance', 'ember-banner'];

const PERKS: MessageKey[] = ['baron.perk.unlimited', 'baron.perk.gold', 'baron.perk.crown', 'baron.perk.courses'];

/** Six coins falling past the knight on a loop (index.css .baron-rain; still under reduced motion). */
function CoinRain() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {[8, 26, 44, 62, 78, 92].map((left, i) => (
        <span key={left} className="baron-rain absolute top-0" style={{ left: `${left}%`, animationDelay: `${i * 0.37}s` }}>
          <CoinIcon className="h-3 w-3" />
        </span>
      ))}
    </span>
  );
}

/**
 * "What's a Baron?" in one look: a knight in the Baron-only gear with coins
 * raining past, the gold-tinted leaderboard row with the coin by the player's
 * own name, and the four perks. Used by the paywall sheet and /supporter, so
 * someone who has never seen a Baron knows what they'd become.
 */
export function BaronShowcase({ className, size = 'md' }: { className?: string; size?: 'md' | 'lg' }) {
  const t = useT();
  const { profile } = useAuth();
  const name = profile?.lichessUsername || profile?.chesscomUsername || profile?.displayName || t('baron.you');
  return (
    <section
      aria-label={t('baron.title')}
      data-testid="baron-showcase"
      className={clsx('border-2 border-text-primary bg-surface flex gap-3 p-3', size === 'lg' && 'sm:gap-5 sm:p-5', className)}
    >
      <div
        className={clsx(
          'relative shrink-0 baron-frame bg-surface-3 self-start',
          size === 'lg' ? 'h-24 w-24 sm:h-32 sm:w-32' : 'h-20 w-20',
        )}
      >
        <PixelKnight equipped={BARON_LOADOUT} className="h-full w-full" title={t('baron.knight')} />
        <CoinRain />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="label flex items-center gap-1.5">
          <CoinIcon className="h-4 w-4" /> {t('baron.title')}
        </h3>
        <div className="baron-row flex items-center gap-2 px-2 py-1" data-testid="baron-showcase-row">
          <span className="truncate font-semibold text-text-primary">{name}</span>
          <CoinIcon className="h-3.5 w-3.5 shrink-0" title={t('baron.tag')} />
          <span className="ml-auto shrink-0 font-mono text-xs font-semibold text-gold-dark">{t('baron.tag')}</span>
        </div>
        <ul className="flex flex-col gap-1 text-sm text-text-primary">
          {PERKS.map((k) => (
            <li key={k} className="flex items-start gap-1.5">
              <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-gold-dark" />
              {t(k)}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * The founder offer while seats last: the first 100 Barons get a call with a
 * founder and a full diagnosis of their games. Hidden once they're gone and
 * for anyone already a Baron (they hold a seat or missed it).
 */
export function FounderOffer({ className }: { className?: string }) {
  const t = useT();
  const { founderSeatsLeft } = useBaronOffers();
  const { isSupporter } = useSupporter();
  if (founderSeatsLeft <= 0 || isSupporter) return null;
  return (
    <div className={clsx('border-2 border-gold-dark bg-accent/15 px-3 py-2 flex flex-col gap-0.5', className)} data-testid="founder-offer">
      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="label">{t('baron.founder.title', { count: String(FOUNDER_SEATS) })}</span>
        <span className="font-mono text-xs font-semibold text-text-primary" data-testid="founder-offer-left">
          {t('baron.founder.left', { left: String(founderSeatsLeft), total: String(FOUNDER_SEATS) })}
        </span>
      </span>
      <span className="text-sm text-text-primary">{t('baron.founder.body')}</span>
    </div>
  );
}
