import clsx from 'clsx';
import { Link } from 'react-router-dom';
import type { OpeningRow, GameOutcomeCode } from '../../lib/openingTable';
import type { OpeningFocusState } from '../../lib/openingFocus';
import { openingScore } from '../../lib/openingElo';
import { CheckIcon } from '../icons/CheckIcon';
import { useT } from '../../i18n/useT';
import type { TourFocus } from './OpeningsTour';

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

const DOT: Record<GameOutcomeCode, string> = {
  W: 'bg-correct',
  L: 'bg-incorrect',
  D: 'bg-text-primary/30',
};

function ResultDots({ recent }: { recent: GameOutcomeCode[] }) {
  const t = useT();
  const count = (c: GameOutcomeCode) => recent.filter((r) => r === c).length;
  return (
    <span
      className="inline-flex gap-[3px]"
      role="img"
      aria-label={t('openings.focus.recentAria', {
        count: recent.length,
        wins: String(count('W')),
        draws: String(count('D')),
        losses: String(count('L')),
      })}
      data-testid="opening-recent"
      data-results={recent.join('')}
    >
      {recent.map((r, i) => (
        <i key={i} className={clsx('h-2.5 w-2.5 rounded-full', DOT[r])} />
      ))}
    </span>
  );
}

/**
 * One of the four most-played openings on /openings (2026-12-16 review,
 * item 6): how many games, the score, the last ten results, the theory exits
 * and the rating they cost, and the plan controls ("Work on this" /
 * "Leave out of plan"). The opening being worked on wears a gold border.
 */
export function OpeningFocusCard({
  row,
  name,
  state,
  exits,
  elo,
  drills,
  course,
  tour,
  onState,
  onDrill,
}: {
  row: OpeningRow;
  name: string;
  state: OpeningFocusState;
  /** Games where the player's own exit from theory cost them. */
  exits: number;
  elo: number;
  /** Trainable exit drills for this opening (its own card trains it, plan or not). */
  drills: number;
  /** A visible course that teaches it ("Learn the …"). */
  course: { slug: string } | null;
  tour: TourFocus;
  onState: (next: OpeningFocusState) => void;
  onDrill: () => void;
}) {
  const t = useT();
  const pct = Math.round(openingScore(row) * 100);
  const out = state === 'out';
  const outline = 'outline outline-[3px] outline-gold-dark outline-offset-4';
  return (
    <section
      className={clsx(
        'card !p-4 flex flex-col gap-2',
        state === 'working' && '!border-[3px] !border-gold-dark',
        out && '!border-dashed !shadow-none',
        tour === 'cards' && outline,
      )}
      data-testid="opening-focus-card"
      data-key={row.key}
      data-state={state}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2 font-sans text-base font-bold text-text-primary">
          <SideSwatch color={row.color} />
          <span className="truncate">{name}</span>
        </h2>
        <span className="shrink-0 text-sm text-text-primary">{t('openings.focus.games', { count: row.games })}</span>
      </div>
      <div className="flex items-baseline gap-2">
        <span
          className={clsx(
            'font-mono text-4xl font-bold tabular-nums',
            pct < 50 ? 'text-incorrect' : 'text-correct',
            tour === 'score' && 'outline outline-[3px] outline-gold-dark outline-offset-2',
          )}
          data-testid="opening-score"
        >
          {pct}%
        </span>
        <span className="text-sm text-text-primary">{t('openings.focus.score')}</span>
      </div>
      <ResultDots recent={row.recent} />
      <p className="text-sm text-text-primary" data-testid="opening-exits">
        {exits > 0 ? t('openings.focus.leftTheory', { count: exits }) : t('openings.focus.noCostly')}
        {elo >= 1 && (
          <>
            {' · '}
            <span className="font-semibold">
              {exits > 0
                ? t('openings.focus.elo', { elo: String(elo) })
                : t('openings.focus.eloBelow', { elo: String(elo) })}
            </span>
          </>
        )}
      </p>
      <div
        className={clsx('mt-1 flex flex-wrap items-center gap-x-3 gap-y-2', tour === 'controls' && outline)}
        data-testid="opening-controls"
      >
        {out ? (
          <>
            <span className="text-sm text-text-primary">{t('openings.focus.notInPlan')}</span>
            <button
              type="button"
              className="text-sm font-semibold text-text-primary underline underline-offset-2"
              onClick={() => onState('in')}
              data-testid="opening-add-back"
            >
              {t('openings.focus.addBack')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="pill gap-1.5"
              aria-pressed={state === 'working'}
              onClick={() => onState(state === 'working' ? 'in' : 'working')}
              data-testid="opening-working"
            >
              {state === 'working' && <CheckIcon className="h-3.5 w-3.5" />}
              {state === 'working' ? t('openings.focus.workingOn') : t('openings.focus.workOn')}
            </button>
            <button
              type="button"
              className="text-sm font-semibold text-text-primary underline underline-offset-2"
              onClick={() => onState('out')}
              data-testid="opening-leave-out"
            >
              {t('openings.focus.leaveOut')}
            </button>
          </>
        )}
      </div>
      {(drills > 0 || course) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {drills > 0 && (
            <button type="button" className="btn-outline h-9 px-3 text-xs" onClick={onDrill} data-testid="drill-opening">
              {t('openings.card.drill', { count: drills })}
            </button>
          )}
          {course && (
            <Link
              to={`/courses/${course.slug}`}
              className="text-sm font-semibold text-text-primary underline underline-offset-2"
              data-testid="opening-course"
            >
              {t('openings.focus.learn', { opening: name })}
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
