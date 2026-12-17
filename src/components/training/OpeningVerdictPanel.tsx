import clsx from 'clsx';
import type { Blunder } from '../../models/blunder';
import type { OpeningVerdict } from '../../state/trainingStore';
import { TheoryMovesLine } from '../openings/TheoryMovesLine';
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
 * After a correct opening answer (2026-12-16 review, item 6): the move and
 * what it is ("e6 · Book move"), then who plays it, as the book's share bars.
 */
export function OpeningVerdictPanel({ blunder, verdict }: { blunder: Blunder; verdict: OpeningVerdict }) {
  const t = useT();
  const data = blunder.drillData && 'theoryMoves' in blunder.drillData ? blunder.drillData : null;

  return (
    <div className="flex flex-col gap-3" data-testid="opening-verdict">
      <p className="text-lg text-text-primary" data-testid="drill-verdict">
        <span className="font-mono font-bold">{verdict.san}</span>
        {' · '}
        <span className={clsx('font-semibold', verdict.kind === 'sound' ? 'text-text-primary' : 'text-correct')}>
          {openingVerdictLabel(verdict, t)}
        </span>
      </p>
      {/* Who plays it: the chart (book moves); the verdict stays short. */}
      {data && data.theoryMoves.length > 0 && (
        <TheoryMovesLine moves={data.theoryMoves} source={data.source} highlightUci={verdict.uci} />
      )}
    </div>
  );
}
