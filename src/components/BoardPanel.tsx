import { useEffect, useMemo, useRef, useState } from 'react';
import { fenPieceCount, installSoundUnlock, playSound } from '../lib/sounds';
import type { Config } from 'chessground/config';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import type { Api } from 'chessground/api';
import { ChessgroundReact } from '../chess/chessgroundReact';
import { isCheck, legalDests, turnColor } from '../chess/legalDests';
import { toKey } from '../chess/moveUtils';
import clsx from 'clsx';

export type Side = 'white' | 'black';

export interface BoardMove {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}

export interface BoardPanelProps {
  fen: string;
  orientation: Side;
  /** 'white' | 'black' | 'both' enables interaction; null disables. */
  movableFor: Side | 'both' | null;
  lastMove?: [string, string] | null;
  shapes?: DrawShape[];
  onMove?: (move: BoardMove) => void;
  /** Disable chessground entirely (view-only). */
  viewOnly?: boolean;
  /** Show rank/file coordinates (default true). */
  coordinates?: boolean;
  /** Play move/capture/check sounds when the position changes by a move (default true). */
  sounds?: boolean;
  className?: string;
  /**
   * Allow premoves (opt-in; bot games only): while it isn't `movableFor`'s
   * turn the player can still drag/click their pieces, which queues a premove
   * (chessground's premove highlight) and reports it through `onPremove`.
   * The board never plays it: the caller does, through its own move path.
   */
  premovable?: boolean;
  /** The caller's queued premove; when it goes back to null the highlight clears. */
  premove?: BoardMove | null;
  /** A premove was queued (or replaced), or cancelled (null; right-click cancels). */
  onPremove?: (move: BoardMove | null) => void;
  /** Only this move (UCI) can be played, e.g. a revealed answer the player plays out. */
  onlyMove?: string | null;
}

/** Promotion choices, nearest the promotion square first (Lichess order). */
const PROMO_PIECES: Array<{ role: 'q' | 'r' | 'b' | 'n'; name: string }> = [
  { role: 'q', name: 'queen' },
  { role: 'n', name: 'knight' },
  { role: 'r', name: 'rook' },
  { role: 'b', name: 'bishop' },
];

export function BoardPanel({
  fen,
  orientation,
  movableFor,
  lastMove,
  shapes,
  onMove,
  viewOnly,
  coordinates = true,
  sounds = true,
  className,
  premovable = false,
  premove = null,
  onPremove,
  onlyMove = null,
}: BoardPanelProps) {
  const apiRef = useRef<Api | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);
  // Bumped when a promotion is cancelled: chessground has already moved the
  // pawn on its own board, so a fresh config puts the position back.
  const [promoCancels, setPromoCancels] = useState(0);

  const dests = useMemo(() => {
    if (viewOnly) return new Map<string, string[]>();
    const all = legalDests(fen);
    if (!onlyMove) return all;
    const from = onlyMove.slice(0, 2);
    const to = onlyMove.slice(2, 4);
    return all.get(from)?.includes(to) ? new Map([[from, [to]]]) : all;
  }, [fen, viewOnly, onlyMove]);
  const turn = useMemo(() => turnColor(fen), [fen]);
  const inCheck = useMemo(() => isCheck(fen), [fen]);

  // One place for board sounds: every screen (training, endgame play-outs,
  // review stepping, refutation autoplay) drives the board through `fen`, so
  // a fen change that comes with a lastMove is a move. Position resets
  // (lastMove null) and the first render stay silent.
  useEffect(() => {
    if (sounds) installSoundUnlock();
  }, [sounds]);
  const prevFenRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevFenRef.current;
    prevFenRef.current = fen;
    if (!sounds || prev === null || prev === fen || !lastMove) return;
    if (inCheck) playSound('check');
    else if (fenPieceCount(fen) < fenPieceCount(prev)) playSound('capture');
    else playSound('move');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen]);

  // Premoves only make sense for one side, and never on a view-only board.
  const premovesOn = premovable && !viewOnly && (movableFor === 'white' || movableFor === 'black');
  // The caller dropped the premove (played, illegal, game over, rematch) or
  // premoves were switched off: clear chessground's own copy and highlight.
  useEffect(() => {
    const api = apiRef.current;
    if (premovable && (!premove || !premovesOn) && api?.state.premovable.current) api.cancelPremove();
  }, [premovable, premove, premovesOn]);

  const lastMoveKey = lastMove ? lastMove.join('-') : '';
  const config = useMemo<Config>(() => {
    const cgDests = new Map<Key, Key[]>();
    for (const [k, v] of dests) cgDests.set(toKey(k), v.map(toKey));
    return {
      fen,
      orientation,
      turnColor: turn,
      check: inCheck ? turn : false,
      lastMove: lastMove ? lastMove.map(toKey) : undefined,
      coordinates,
      viewOnly: !!viewOnly,
      animation: { enabled: true, duration: 200 },
      highlight: { lastMove: true, check: true },
      movable: {
        free: false,
        color: viewOnly || !movableFor ? undefined : movableFor === 'both' ? 'both' : movableFor,
        dests: cgDests,
        showDests: true,
        events: {
          after: (orig: string, dest: string) => {
            if (!onMove) return;
            const isPromotion = needsPromotion(fen, orig, dest);
            if (isPromotion) {
              setPendingPromo({ from: orig, to: dest });
              return;
            }
            onMove({ from: orig, to: dest });
          },
        },
      },
      // Only boards that opt in touch chessground's premove settings, so
      // every other board keeps exactly the behaviour it had.
      ...(premovable
        ? {
            premovable: {
              enabled: premovesOn,
              showDests: true,
              castle: true,
              events: {
                set: (orig: string, dest: string) => onPremove?.({ from: orig, to: dest }),
                unset: () => onPremove?.(null),
              },
            },
          }
        : {}),
      drawable: {
        enabled: true,
        visible: true,
        shapes: shapes ?? [],
      },
    };
    // lastMove by value: callers often rebuild the tuple every render, and a
    // new config re-`set`s the whole board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, orientation, turn, inCheck, lastMoveKey, movableFor, onMove, shapes, dests, viewOnly, coordinates, promoCancels, premovable, premovesOn, onPremove]);

  return (
    <div className={clsx('relative aspect-square w-full max-w-[min(640px,calc(100dvh-var(--board-chrome,5rem)))] mx-auto', className)}>
      <ChessgroundReact
        config={config}
        className="w-full h-full"
        onReady={(api) => {
          apiRef.current = api;
        }}
      />
      {pendingPromo && (
        <PromotionChooser
          square={pendingPromo.to}
          color={turn}
          orientation={orientation}
          onPick={(role) => {
            if (onMove) onMove({ from: pendingPromo.from, to: pendingPromo.to, promotion: role });
            setPendingPromo(null);
          }}
          onCancel={() => {
            setPendingPromo(null);
            setPromoCancels((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

/**
 * The promotion picker, Lichess style: the four pieces in the promoting
 * side's colour and the player's piece set (the board's own piece CSS, via
 * `.cg-wrap piece.<role>.<color>`), stacked over the promotion square's file
 * from the board edge inward. Clicking anywhere else cancels.
 */
function PromotionChooser({
  square,
  color,
  orientation,
  onPick,
  onCancel,
}: {
  square: string;
  color: Side;
  orientation: Side;
  onPick: (role: 'q' | 'r' | 'b' | 'n') => void;
  onCancel: () => void;
}) {
  const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const col = orientation === 'white' ? file : 7 - file;
  // The promotion rank sits at the top of the view when the promoting side
  // is the side at the bottom.
  const fromTop = color === orientation;
  return (
    <div
      className="cg-wrap promotion-chooser"
      role="dialog"
      aria-label="Choose a promotion piece"
      onClick={onCancel}
    >
      {PROMO_PIECES.map((p, i) => {
        const row = fromTop ? i : 7 - i;
        return (
          <button
            key={p.role}
            type="button"
            className="promotion-choice"
            style={{ left: `${col * 12.5}%`, top: `${row * 12.5}%` }}
            onClick={(e) => {
              e.stopPropagation();
              onPick(p.role);
            }}
            aria-label={`Promote to ${p.name}`}
          >
            <CgPiece className={`${p.name} ${color}`} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * A chessground `<piece>` element, so the board's piece-set CSS
 * (`.cg-wrap piece.<role>.<color>`) draws it. Created through the DOM because
 * React warns about the unknown tag.
 */
function CgPiece({ className }: { className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const el = document.createElement('piece');
    el.className = className;
    host.replaceChildren(el);
  }, [className]);
  return <span ref={ref} className="contents" />;
}

function needsPromotion(fen: string, from: string, to: string): boolean {
  // 7th-rank pawn moving to 8th, or 2nd-rank pawn moving to 1st
  const fromRank = from[1];
  const toRank = to[1];
  const fenBoard = fen.split(' ')[0];
  // Find piece at `from` square by walking ranks (FEN top is rank 8).
  const ranks = fenBoard.split('/');
  const fileIdx = from.charCodeAt(0) - 'a'.charCodeAt(0);
  const rankIdx = 8 - Number.parseInt(fromRank, 10);
  const row = ranks[rankIdx] ?? '';
  let i = 0;
  for (const ch of row) {
    if (/\d/.test(ch)) {
      i += Number.parseInt(ch, 10);
    } else {
      if (i === fileIdx) {
        if (ch.toLowerCase() === 'p') {
          return (
            (ch === 'P' && fromRank === '7' && toRank === '8') ||
            (ch === 'p' && fromRank === '2' && toRank === '1')
          );
        }
        return false;
      }
      i++;
    }
  }
  return false;
}
