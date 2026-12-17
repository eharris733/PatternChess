import { useMemo } from 'react';
import clsx from 'clsx';
import { drillLines, type LineMove } from '../../chess/openingLine';
import { parseGame } from '../../services/pgnParserService';
import type { GameRecord } from '../../models/gameRecord';
import { useT } from '../../i18n/useT';

type Preview = { fen: string; lastMove: [string, string] | null } | null;

/**
 * An opening drill's move lists (2026-12-16 review, item 6): "Opening", the
 * moves that lead to the position, and after the solve "Your games", the
 * line the player's own game took from there. Every move is a button that
 * puts its position on the board; "Back to the position" returns.
 */
export function OpeningDrillLines({
  drillFen,
  game,
  solved,
  preview,
  onPreview,
}: {
  drillFen: string;
  game: GameRecord | null;
  solved: boolean;
  preview: Preview;
  onPreview: (p: Preview) => void;
}) {
  const t = useT();
  const lines = useMemo(() => (game?.pgn ? drillLines(parseGame(game.pgn), drillFen) : null), [game?.pgn, drillFen]);
  if (!lines || lines.opening.length === 0) return null;

  const last = lines.opening.length - 1;
  const pick = (m: LineMove, isDrillPosition: boolean) =>
    // Unsolved, the position itself is the live board: clicking it goes back.
    onPreview(isDrillPosition && !solved ? null : { fen: m.fen, lastMove: m.lastMove });

  return (
    <div className="flex flex-col gap-3" data-testid="opening-lines">
      <MoveRow
        title={t('train.opening.lineOpening')}
        moves={lines.opening}
        active={(m, i) => (preview ? preview.fen === m.fen : !solved && i === last)}
        onPick={(m, i) => pick(m, i === last)}
        testId="opening-line"
      />
      {solved && lines.game.length > 0 && (
        <MoveRow
          title={t('train.opening.lineGames')}
          moves={lines.game}
          active={(m) => !!preview && preview.fen === m.fen}
          onPick={(m) => pick(m, false)}
          testId="opening-game-line"
        />
      )}
      {preview && (
        <button
          type="button"
          className="self-start text-sm font-semibold text-text-primary underline underline-offset-2"
          onClick={() => onPreview(null)}
          data-testid="opening-line-back"
        >
          {t('train.opening.backToPosition')}
        </button>
      )}
    </div>
  );
}

function MoveRow({
  title,
  moves,
  active,
  onPick,
  testId,
}: {
  title: string;
  moves: LineMove[];
  active: (m: LineMove, i: number) => boolean;
  onPick: (m: LineMove, i: number) => void;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label">{title}</span>
      <ol className="flex flex-wrap gap-1" data-testid={testId}>
        {moves.map((m, i) => {
          const on = active(m, i);
          return (
            <li key={`${i}-${m.label}`}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(m, i)}
                className={clsx(
                  'px-1.5 py-0.5 font-mono text-sm border-2',
                  on ? 'border-text-primary bg-text-primary text-bg' : 'border-transparent hover:border-text-primary/40',
                )}
              >
                {m.label}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
