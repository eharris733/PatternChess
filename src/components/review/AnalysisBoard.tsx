import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import clsx from 'clsx';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { BoardPanel, type BoardMove } from '../BoardPanel';
import { ChevronIcon } from '../icons/ChevronIcon';
import { TrashIcon } from '../icons/TrashIcon';
import { cachedNodeEval, evaluateNode } from '../../review/buildReview';
import {
  addMove,
  deleteVariation,
  lineEnd,
  nextNode,
  notationLines,
  prevNode,
  ROOT_ID,
  type MoveTree,
} from '../../review/moveTree';
import { evalBarWhite, formatEval, REVIEW_CLASS_LABEL, TERMINAL_LABEL, terminalState, type ReviewClass } from '../../review/reviewLogic';
import type { PositionEval } from '../../stockfish/stockfishWorkerClient';
import { BRILLIANT_BADGE, GREAT_BADGE } from '../../review/moveClassStyle';

export const CLASS_COLOR: Record<ReviewClass, string> = {
  brilliant: BRILLIANT_BADGE,
  great: GREAT_BADGE,
  good: 'bg-correct text-white',
  inaccuracy: 'bg-surface-3 text-text-primary',
  mistake: 'bg-mistake text-white',
  blunder: 'bg-incorrect text-white',
};

const LEGEND_ORDER: readonly ReviewClass[] = ['brilliant', 'great', 'inaccuracy', 'mistake', 'blunder'];

export function uciShape(uci: string | null | undefined, brush: string): DrawShape[] {
  if (!uci) return [];
  return [{ orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush }];
}

/** SAN of a UCI line from `fen` (stops at the first illegal move). */
export function lineSan(fen: string, ucis: readonly string[], max = 6): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const u of ucis.slice(0, max)) {
    try {
      out.push(chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

/** The analysis board's engine for one position: depth 14 on demand, cached. */
function useNodeEval(fen: string, enabled: boolean): PositionEval | null {
  const [ev, setEv] = useState<{ fen: string; ev: PositionEval } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const hit = cachedNodeEval(fen);
    if (hit) {
      setEv({ fen, ev: hit });
      return;
    }
    let live = true;
    // Stepping through moves quickly searches only where you stop.
    const t = window.setTimeout(() => {
      void evaluateNode(fen)
        .then((e) => live && setEv({ fen, ev: e }))
        .catch(() => undefined);
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [fen, enabled]);
  return enabled && ev?.fen === fen ? ev.ev : null;
}

interface ReviewBoardProps {
  tree: MoveTree;
  cursor: string;
  onCursor: (id: string) => void;
  onTree: (tree: MoveTree, cursor: string) => void;
  orientation: 'white' | 'black';
  /** Moves on the board branch a variation (off while a question is open). */
  movable?: boolean;
  /** Arrows the caller adds (the played and best move on a question's position). */
  shapes?: DrawShape[];
  engineOn: boolean;
  onEngineToggle: () => void;
}

/**
 * The review's analysis board: play any move to branch a variation, step
 * through with the buttons or the arrow keys, and switch the engine on for an
 * eval and best-move arrow of the position you're looking at.
 */
export function ReviewBoard({ tree, cursor, onCursor, onTree, orientation, movable = true, shapes = [], engineOn, onEngineToggle }: ReviewBoardProps) {
  const node = tree.nodes[cursor] ?? tree.nodes[ROOT_ID];
  const fen = node.fen;
  const over = useMemo(() => {
    const state = terminalState(fen);
    return state ? TERMINAL_LABEL[state] : null;
  }, [fen]);
  const ev = useNodeEval(fen, engineOn && !over);
  const side = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const bestSan = useMemo(() => (ev ? lineSan(fen, ev.principalVariation) : []), [ev, fen]);

  const go = (id: string | null) => {
    if (id) onCursor(id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.key === 'ArrowLeft') go(prevNode(tree, cursor));
      else if (e.key === 'ArrowRight') go(nextNode(tree, cursor));
      else if (e.key === 'Home') go(ROOT_ID);
      else if (e.key === 'End') go(lineEnd(tree, cursor));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onMove = (mv: BoardMove) => {
    const chess = new Chess(fen);
    try {
      const m = chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? 'q' });
      const { tree: next, id } = addMove(tree, cursor, { uci: m.from + m.to + (m.promotion ?? ''), san: m.san, fen: chess.fen() });
      onTree(next, id);
    } catch {
      /* illegal: the board snaps back */
    }
  };

  const whiteWin = evalBarWhite(fen, ev?.scoreCp ?? null);
  const navBtn = 'inline-flex h-10 flex-1 items-center justify-center border-2 border-text-primary bg-surface hover:bg-text-primary/5 disabled:opacity-40';
  return (
    <div className="flex flex-col gap-2" data-testid="analysis-board">
      <BoardPanel
        fen={fen}
        orientation={orientation}
        movableFor={movable ? 'both' : null}
        lastMove={node.uci ? [node.uci.slice(0, 2), node.uci.slice(2, 4)] : null}
        shapes={[...shapes, ...(ev?.bestMove ? uciShape(ev.bestMove, 'paleBlue') : [])]}
        onMove={movable ? onMove : undefined}
      />
      <div className="flex items-stretch gap-1.5" role="toolbar" aria-label="Move navigation">
        <button type="button" className={navBtn} onClick={() => go(ROOT_ID)} disabled={cursor === ROOT_ID} aria-label="First move">
          <ChevronIcon className="h-4 w-4 rotate-180" />
          <ChevronIcon className="-ml-2.5 h-4 w-4 rotate-180" />
        </button>
        <button type="button" className={navBtn} onClick={() => go(prevNode(tree, cursor))} disabled={cursor === ROOT_ID} aria-label="Previous move" data-testid="nav-prev">
          <ChevronIcon className="h-5 w-5 rotate-180" />
        </button>
        <button type="button" className={navBtn} onClick={() => go(nextNode(tree, cursor))} disabled={!nextNode(tree, cursor)} aria-label="Next move" data-testid="nav-next">
          <ChevronIcon className="h-5 w-5" />
        </button>
        <button type="button" className={navBtn} onClick={() => go(lineEnd(tree, cursor))} disabled={!nextNode(tree, cursor)} aria-label="Last move">
          <ChevronIcon className="h-4 w-4" />
          <ChevronIcon className="-ml-2.5 h-4 w-4" />
        </button>
        <button
          type="button"
          className={clsx(navBtn, 'flex-[1.4] font-mono text-xs uppercase', engineOn && 'bg-accent/15')}
          aria-pressed={engineOn}
          onClick={onEngineToggle}
          data-testid="engine-toggle"
        >
          Engine
        </button>
      </div>
      {engineOn && (
        <div className="flex items-center gap-2 border-2 border-text-primary bg-surface px-2 py-1.5" data-testid="engine-line">
          <span className="min-w-14 shrink-0 whitespace-nowrap font-mono text-sm font-semibold" data-testid="engine-eval">
            {over ?? (ev ? formatEval(ev.scoreCp, side) : '…')}
          </span>
          <div className="relative h-2 w-10 shrink-0 border border-text-primary bg-text-primary" aria-hidden data-testid="engine-bar">
            <div className="absolute inset-y-0 left-0 bg-surface" style={{ width: `${whiteWin}%` }} data-testid="engine-bar-white" />
          </div>
          <span className="min-w-0 truncate font-mono text-xs">
            {ev ? bestSan.join(' ') : over ? '' : `Depth 14…`}
          </span>
        </div>
      )}
    </div>
  );
}

interface MoveListProps {
  tree: MoveTree;
  cursor: string;
  onCursor: (id: string) => void;
  onTree: (tree: MoveTree, cursor: string) => void;
  /** Verdict of a game move (main-line node), for colouring. */
  classOf?: (id: string) => ReviewClass | null;
  className?: string;
}

/** The move list: the game and every side line right after its branch, tap to jump. */
export function MoveTreeList({ tree, cursor, onCursor, onTree, classOf, className }: MoveListProps) {
  const lines = useMemo(() => notationLines(tree), [tree]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-node="${cursor}"]`);
    const c = box.current;
    if (!el || !c || c.scrollHeight <= c.clientHeight) return;
    const top = el.offsetTop - c.offsetTop;
    if (top < c.scrollTop || top > c.scrollTop + c.clientHeight - el.offsetHeight) c.scrollTop = top - c.clientHeight / 2;
  }, [cursor]);
  const onVariation = !tree.nodes[cursor]?.main;
  return (
    <div className={clsx('flex flex-col gap-2', className)}>
      <div ref={box} className="flex max-h-72 flex-col gap-1 overflow-y-auto" data-testid="review-moves">
        {lines.map((line, li) => (
          <div
            key={li}
            className={clsx('flex flex-wrap gap-1', line.depth > 0 && 'border-l-2 border-text-primary/40 pl-2')}
            style={{ marginLeft: Math.max(0, line.depth - 1) * 12 }}
            data-depth={line.depth}
          >
            {line.items.map((it) => {
              const c = it.main ? classOf?.(it.id) ?? null : null;
              return (
                <button
                  key={it.id}
                  type="button"
                  data-node={it.id}
                  data-main={it.main ? '1' : '0'}
                  onClick={() => onCursor(it.id)}
                  className={clsx(
                    'border px-1.5 py-0.5 font-mono',
                    it.main ? 'text-xs' : 'text-[11px] italic',
                    cursor === it.id ? 'border-2 border-text-primary' : 'border-text-primary/20',
                    c && c !== 'good' ? CLASS_COLOR[c] : '',
                  )}
                  title={c && c !== 'good' ? REVIEW_CLASS_LABEL[c] : undefined}
                >
                  {it.text}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {/* What the colours mean, for the ones in this game (audit 4.14: Brilliant and Great are two close blues). */}
      {(() => {
        const used = new Set<ReviewClass>();
        for (const line of lines) for (const it of line.items) {
          const c = it.main ? classOf?.(it.id) ?? null : null;
          if (c && c !== 'good') used.add(c);
        }
        const shown = LEGEND_ORDER.filter((c) => used.has(c));
        if (shown.length === 0) return null;
        return (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="review-legend">
            {shown.map((c) => (
              <span key={c} className={clsx('px-1.5 py-0.5 font-mono text-[11px]', CLASS_COLOR[c])}>
                {REVIEW_CLASS_LABEL[c]}
              </span>
            ))}
          </div>
        );
      })()}
      {onVariation && (
        <button
          type="button"
          className="btn-ghost self-start"
          onClick={() => {
            const r = deleteVariation(tree, cursor);
            onTree(r.tree, r.id);
          }}
          data-testid="delete-line"
        >
          <TrashIcon className="mr-1 h-4 w-4" /> Delete this line
        </button>
      )}
    </div>
  );
}

/**
 * The feedback popup: pinned to the bottom of the screen on a phone (no
 * scrolling to read it), floating bottom-right on desktop. Collapses to a bar
 * so the board and move list stay usable while you explore.
 */
export function FeedbackSheet({
  title,
  collapsed,
  onToggle,
  children,
  testId,
}: {
  title: React.ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Feedback"
      className="sheet-in fixed inset-x-0 bottom-0 z-30 border-t-2 border-text-primary bg-surface shadow-card lg:inset-x-auto lg:bottom-6 lg:right-6 lg:w-[400px] lg:border-2"
      data-testid={testId}
    >
      <div className="flex items-center gap-2 px-4 pt-3">
        <div className="min-w-0 flex-1">{title}</div>
        <button
          type="button"
          className="btn-ghost h-8 px-2"
          onClick={onToggle}
          aria-expanded={!collapsed}
          data-testid="sheet-toggle"
        >
          {collapsed ? 'Show' : 'Hide'}
          <ChevronIcon className={clsx('ml-1 h-4 w-4', collapsed ? '-rotate-90' : 'rotate-90')} />
        </button>
      </div>
      <div className={clsx('flex max-h-[45vh] flex-col gap-3 overflow-y-auto px-4 pb-4 pt-2', collapsed && 'hidden')}>{children}</div>
      {collapsed && <div className="h-3" />}
    </div>
  );
}
