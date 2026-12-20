import type { ReactNode } from 'react';
import clsx from 'clsx';
import type { Blunder } from '../../models/blunder';
import type { OpeningVerdict } from '../../state/trainingStore';
import { TheoryMovesLine } from '../openings/TheoryMovesLine';
import { OpeningPositionGames } from './OpeningPositionGames';
import { useT, type Translator } from '../../i18n/useT';

/** "Book move" / "Engine's top move" / "Good move" for a correct opening answer. */
export function openingVerdictLabel(v: OpeningVerdict, t: Translator): string {
  switch (v.kind) {
    case 'book':
      return t('verdict.bookMove');
    case 'best':
      return t('verdict.engineMove');
    case 'sound':
      return t('train.drill.good');
  }
}

/** One line for the phone's result bar: "e6 · Book move". */
export function openingVerdictHeadline(v: OpeningVerdict, t: Translator): string {
  return `${v.san} · ${openingVerdictLabel(v, t)}`;
}

/**
 * An answered opening drill (review round 2): the move and what it is
 * ("e6 · Book move"), what strong players play here as the book's share
 * bars (only moves with book games; none past the book), and the player's
 * own games from this position. `revealed`: the answer after three misses,
 * so the headline isn't a success colour.
 */
export function OpeningVerdictPanel({
  blunder,
  verdict,
  played = null,
  revealed = false,
}: {
  blunder: Blunder;
  verdict: OpeningVerdict;
  /** "In 3 games you played 4…h6 here.": hidden until now. */
  played?: ReactNode;
  revealed?: boolean;
}) {
  const t = useT();
  const data = blunder.drillData && 'theoryMoves' in blunder.drillData ? blunder.drillData : null;
  const bookMoves = (data?.theoryMoves ?? []).filter((m) => m.games > 0);

  return (
    <div className="flex flex-col gap-4" data-testid="opening-verdict">
      <p className="text-lg text-text-primary" data-testid="drill-verdict">
        <span className="font-mono font-bold">{verdict.san}</span>
        {' · '}
        <span
          className={clsx('font-semibold', revealed || verdict.kind === 'sound' ? 'text-text-primary' : 'text-correct')}
        >
          {openingVerdictLabel(verdict, t)}
        </span>
      </p>
      {played && (
        <p className="text-text-primary" data-testid="opening-game-move">
          {played}
        </p>
      )}
      {bookMoves.length > 0 && <TheoryMovesLine moves={bookMoves} source="book" highlightUci={verdict.uci} />}
      <OpeningPositionGames blunder={blunder} />
    </div>
  );
}
