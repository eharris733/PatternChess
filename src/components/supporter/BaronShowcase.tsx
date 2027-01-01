import { useId, useState } from 'react';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useMyLook } from '../../hooks/useMyLook';
import { PixelKnight } from '../journey/pixels';
import { FlairBadge } from '../FlairBadge';
import type { AvatarParts } from '../../lib/avatar';
import { CoinIcon } from '../icons/CoinIcon';
import { useBaronOffers } from '../../hooks/useBaronOffers';
import { useSupporter } from '../../hooks/useSupporter';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { FOUNDER_SEATS } from '../../lib/baronOffers';
import { rankFor, rankId, withRenown } from '../../lib/ranks';
import { publicName } from '../../lib/publicName';
import { useT } from '../../i18n/useT';

/** Where the coins sit around the knight, as fractions of the frame: [left, top, size]. */
const COINS: readonly [number, number, number][] = [
  [0.06, 0.1, 0.07],
  [0.82, 0.06, 0.06],
  [0.88, 0.5, 0.07],
  [0.04, 0.62, 0.06],
  [0.7, 0.84, 0.06],
  [0.16, 0.86, 0.05],
];

/**
 * The knight in the gold Baron frame with coins around it, on a dark board
 * (2026-12-30: personalised). Signed in, it's the player's own knight: their
 * face and the gear it shows now (`equipped` overrides, e.g. the sheet swaps
 * in a tapped item); signed out, the plain default knight. Never Baron-only
 * gear the player hasn't earned. Size it with className; the coins scale.
 */
export function BaronPortrait({ equipped, face, className, title }: { equipped?: readonly string[]; face?: Partial<AvatarParts> | null; className?: string; title?: string }) {
  const look = useMyLook();
  const gear = equipped ?? look.data ?? [];
  return (
    <div
      className={clsx('relative shrink-0 overflow-hidden border-4 border-gold-dark bg-[#2A1A12] shadow-card', className)}
      data-testid="baron-portrait"
      data-gear={gear.join(',')}
      data-face={face ? Object.entries(face).map(([k, v]) => `${k}:${v}`).join(',') : undefined}
    >
      <PixelKnight equipped={gear} faceOverride={face} className="absolute inset-[7%] h-[86%] w-[86%]" title={title} />
      {COINS.map(([x, y, s], i) => (
        <span
          key={i}
          aria-hidden
          className="baron-bob absolute"
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${s * 100}%`, height: `${s * 100}%`, animationDelay: `${i * 0.4}s` }}
        >
          <CoinIcon className="h-full w-full" />
        </span>
      ))}
    </div>
  );
}

/** The name a player goes by on leaderboards (publicName, as publicLabel on the server), or "You" signed out. */
export function useBaronName(): string {
  const t = useT();
  const { profile } = useAuth();
  if (!profile) return t('baron.you');
  return publicName({ id: profile.id, lichess: profile.lichessUsername, chesscom: profile.chesscomUsername });
}

/**
 * The player's own gold leaderboard row: name, the Baron coin and their
 * knight rank once known (`rank={false}` leaves the tag at "Baron").
 */
export function BaronNameRow({ className, rank = true, tag = true, flair }: { className?: string; rank?: boolean | 'wide'; tag?: boolean; /** A flair title to show on the row (the Baron sheet's preview). */ flair?: string | null }) {
  const t = useT();
  const name = useBaronName();
  const totals = useTrainingTotals();
  const held = totals.data ? rankFor(totals.data) : null;
  const rankName = held ? withRenown(t.label('rank', rankId(held.current), held.current.name), held.renown) : null;
  return (
    <div
      className={clsx('flex min-w-0 items-center gap-2 border-2 border-gold-dark bg-gold-light/25 px-3', className)}
      data-testid="baron-showcase-row"
    >
      <span className="truncate font-bold text-text-primary">{name}</span>
      <CoinIcon className="h-4 w-4 shrink-0" title={t('baron.tag')} />
      {flair && (
        <span className="shrink-0" data-testid="baron-row-flair">
          <FlairBadge flair={flair} size="sm" />
        </span>
      )}
      {tag && (
        // The coin already says Baron: with a rank, the tag is the rank alone, never both titles (audit 3.9).
        <span className="ml-auto shrink-0 whitespace-nowrap font-mono text-xs font-bold uppercase text-gold-dark" data-testid="baron-row-tag">
          {rank && rankName ? (
            rank === 'wide' ? (
              <>
                <span className="lg:hidden">{t('baron.tag')}</span>
                <span className="hidden lg:inline">{rankName}</span>
              </>
            ) : (
              rankName
            )
          ) : (
            t('baron.tag')
          )}
        </span>
      )}
    </div>
  );
}

/**
 * The founder offer while seats last, as one strip: the first 100 Barons get
 * a call with the founders and a diagnosis of their games, and how many seats
 * are left (live, `baron.offers`). The strip is a button: it opens three short
 * lines on what it is, who gets it and how it's booked. Hidden once the seats
 * are gone and for anyone already a Baron. `short` is the phone/sheet wording;
 * `responsive` switches at lg.
 */
export function FounderOffer({ className, variant = 'responsive' }: { className?: string; variant?: 'short' | 'responsive' }) {
  const t = useT();
  const { founderSeatsLeft } = useBaronOffers();
  const { isSupporter } = useSupporter();
  const [open, setOpen] = useState(false);
  const id = useId();
  if (founderSeatsLeft <= 0 || isSupporter) return null;
  const left = String(founderSeatsLeft);
  const total = String(FOUNDER_SEATS);
  const wide = variant === 'responsive';
  return (
    <div className={clsx('flex flex-col border-2 border-gold-dark bg-surface-3', className)} data-testid="founder-offer">
      <button
        type="button"
        className={clsx('flex h-10 w-full items-center gap-2 px-3.5 text-left hover:bg-gold-light/20', wide && 'lg:h-11')}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        data-testid="founder-offer-toggle"
      >
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-text-primary lg:text-sm">
          {wide && <span className="hidden lg:inline">{t('baron.founder.strip', { count: total })}</span>}
          <span className={clsx(wide && 'lg:hidden')}>{t('baron.founder.stripShort')}</span>
        </span>
        <span className="shrink-0 whitespace-nowrap font-mono text-[13px] font-bold text-text-primary" data-testid="founder-offer-left">
          {founderSeatsLeft >= FOUNDER_SEATS ? (
            // No seat taken yet: the cap, never "100 of 100 left".
            <>
              {wide && <span className="hidden lg:inline">{t('baron.founder.limited', { total })}</span>}
              <span className={clsx(wide && 'lg:hidden')}>{t('baron.founder.limitedShort', { total })}</span>
            </>
          ) : (
            <>
              {wide && <span className="hidden lg:inline">{t('baron.founder.left', { left, total })}</span>}
              <span className={clsx(wide && 'lg:hidden')}>{t('baron.founder.leftShort', { left })}</span>
            </>
          )}
        </span>
        <svg viewBox="0 0 10 10" shapeRendering="crispEdges" className={clsx('h-3 w-3 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden="true">
          <path d="M1 3h1v1h1v1h1v1h2V5h1V4h1V3h1v1H8v1H7v1H6v1H4V6H3V5H2V4H1z" fill="currentColor" />
        </svg>
        <span className="sr-only">{t('baron.founder.whatsThis')}</span>
      </button>
      {open && (
        <ul id={id} className="flex flex-col gap-0.5 border-t-2 border-gold-dark/40 px-3.5 py-2 text-xs text-text-primary sm:text-[13px]" data-testid="founder-offer-details">
          <li className="truncate whitespace-nowrap font-semibold">{t('baron.founder.what')}</li>
          <li className="truncate whitespace-nowrap">{t('baron.founder.what2')}</li>
          <li className="truncate whitespace-nowrap">{t('baron.founder.who', { count: total })}</li>
          <li className="truncate whitespace-nowrap">{t('baron.founder.how')}</li>
        </ul>
      )}
    </div>
  );
}
