import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { DeviationLeak } from '../../chess/openingDeviation';
import { srBucket, type Blunder } from '../../models/blunder';
import { MiniBoard } from '../MiniBoard';
import openingBoards from '../../generated/openingBoards.json';
import { BackLink } from '../BackLink';
import { LockIcon } from '../icons/LockIcon';
import { DeviationCard } from './DeviationCard';
import { useT } from '../../i18n/useT';

/** Small square in the side's colour — the chess way to say "as White/Black". */
export function SideSwatch({ color }: { color: 'white' | 'black' }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'inline-block h-3.5 w-3.5 shrink-0 border-2 border-text-primary',
        color === 'white' ? 'bg-[#ffffff]' : 'bg-[#1a1a1a]',
      )}
    />
  );
}

/** One opening on /openings: the player's games in it and the moves they can drill. */
export interface OpeningEntry {
  key: string;
  family: string;
  color: 'white' | 'black';
  name: string;
  games: number;
  /** Share of those games won, in percent; null when none are finished. */
  wonPct: number | null;
  /** Theory exits worth training, most costly first. */
  leaks: DeviationLeak[];
  drills: Blunder[];
  /** The engine still has exits of this opening to score. */
  checking: boolean;
}

/** The drills still on the way to mastered: "4 to fix". */
export function movesToFix(entry: Pick<OpeningEntry, 'drills'>): Blunder[] {
  return entry.drills.filter((d) => srBucket(d) !== 'mastered');
}

const STANDARD_BOARD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

/** What the opening looks like (scripts/build-opening-book.mjs), from the player's side. */
export function OpeningBoard({ family, color, className }: { family: string; color: 'white' | 'black'; className?: string }) {
  const board = (openingBoards as Record<string, string>)[family] ?? STANDARD_BOARD;
  return (
    <MiniBoard
      fen={`${board} w - - 0 1`}
      orientation={color}
      className={clsx('shrink-0 border-2 border-text-primary', className)}
    />
  );
}

/**
 * An opening on the /openings list (2026-12-19): the whole card opens it, and
 * it shows the opening on a board and says two things, how many games and how
 * many moves there are to fix. No mastery boxes: mastery belongs to a position.
 */
export function OpeningCard({ entry, left, onOpen }: { entry: OpeningEntry; left: boolean; onOpen: () => void }) {
  const t = useT();
  const fix = movesToFix(entry).length;
  const state =
    fix > 0
      ? t('openings.list.toFix', { count: fix })
      : entry.drills.length > 0
        ? t('openings.card.mastered', { mastered: entry.drills.length, total: entry.drills.length })
        : entry.checking
          ? t('openings.list.checking')
          : t('openings.list.nothing');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={clsx(
        'card !p-3 flex w-full items-center gap-3 text-left transition-colors hover:bg-accent/10',
        left && '!border-dashed !shadow-none',
      )}
      data-testid="opening-card"
      data-key={entry.key}
    >
      <OpeningBoard family={entry.family} color={entry.color} className="w-20 sm:w-24" />
      <span className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-text-primary">
        <span className="flex min-w-0 items-center gap-2">
          <SideSwatch color={entry.color} />
          <span className="heading-md min-w-0 truncate">{entry.name}</span>
          {/* Two Caro-Kann cards were told apart only by the swatch (audit 4.14). */}
          <span className="shrink-0 whitespace-nowrap font-mono text-xs text-text-primary" data-testid="opening-side">
            {t(entry.color === 'white' ? 'openings.asWhite' : 'openings.asBlack')}
          </span>
        </span>
        <span data-testid="opening-record">
          {t('openings.focus.games', { count: entry.games })}
          {entry.wonPct != null && ` · ${t('openings.won', { pct: String(entry.wonPct) })}`}
        </span>
        <span className="font-semibold">{state}</span>
        {left && <span>{t('openings.focus.notInPlan')}</span>}
      </span>
    </button>
  );
}

/**
 * One opening, opened from its card: what there is to fix and one main
 * button. The moves themselves stay folded until asked for.
 */
export function OpeningDetail({
  entry,
  left,
  locked,
  course,
  onDrill,
  onToggleLeft,
}: {
  entry: OpeningEntry;
  /** Left out of the daily plan. */
  left: boolean;
  locked: boolean;
  /** A visible course that teaches it ("Learn the …"). */
  course: { slug: string } | null;
  onDrill: (drills: Blunder[]) => void;
  onToggleLeft: () => void;
}) {
  const t = useT();
  const [showMoves, setShowMoves] = useState(false);
  const fix = movesToFix(entry);
  const toDrill = fix.length > 0 ? fix : entry.drills;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4" data-testid="opening-detail">
      <BackLink to="/openings" label={t('openings.detail.back')} />
      <section className="card flex flex-col gap-4">
        <h1 className="heading-lg flex items-center gap-2">
          <SideSwatch color={entry.color} />
          <span className="min-w-0">{t(entry.color === 'white' ? 'yg.openings.asWhite' : 'yg.openings.asBlack', { name: entry.name })}</span>
        </h1>
        <OpeningBoard family={entry.family} color={entry.color} className="w-44 sm:w-56" />
        <p className="text-text-primary" data-testid="opening-summary">
          {t('openings.detail.played', { count: entry.games })}{' '}
          {entry.wonPct != null && `${t('openings.detail.won', { pct: String(entry.wonPct) })} `}
          {fix.length > 0
            ? t('openings.detail.toFix', { count: fix.length })
            : entry.drills.length === 0 && entry.checking
              ? t('openings.card.stillChecking')
              : t('openings.detail.nothing')}
        </p>
        {toDrill.length > 0 && (
          <button type="button" className="btn-primary gap-2" onClick={() => onDrill(toDrill)} data-testid="drill-opening">
            {locked && <LockIcon className="h-4 w-4" />}
            {t('openings.card.drill', { count: toDrill.length })}
          </button>
        )}
        {course && (
          <Link
            to={`/courses/${course.slug}`}
            className="self-start text-sm font-semibold text-text-primary underline underline-offset-2"
            data-testid="opening-course"
          >
            {t('openings.focus.learn', { opening: entry.name })}
          </Link>
        )}
        {entry.leaks.length > 0 && (
          <button
            type="button"
            className="self-start text-sm font-semibold text-text-primary underline underline-offset-2"
            aria-expanded={showMoves}
            onClick={() => setShowMoves((v) => !v)}
            data-testid="opening-moves-toggle"
          >
            {showMoves ? t('openings.detail.hideMoves') : t('openings.detail.showMoves')}
          </button>
        )}
        <button
          type="button"
          className="self-start text-sm font-semibold text-text-primary underline underline-offset-2"
          onClick={onToggleLeft}
          data-testid={left ? 'opening-add-back' : 'opening-leave-out'}
        >
          {left ? t('openings.focus.addBack') : t('openings.focus.leaveOut')}
        </button>
      </section>
      {showMoves && (
        <ul className="flex flex-col gap-3">
          {entry.leaks.map((leak) => (
            <DeviationCard
              key={leak.key}
              leak={leak}
              color={entry.color}
              openingLabel={entry.name}
              drill={entry.drills.find((d) => d.id === leak.blunderId) ?? null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
