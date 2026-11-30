import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { ChessgroundReact } from '../../chess/chessgroundReact';
import { MiniBoard } from '../MiniBoard';
import { parseGame } from '../../services/pgnParserService';
import { useScanFeedStore, type ScanBlunder } from '../../state/scanFeedStore';
import { useT } from '../../i18n/useT';

/** One new position every TICK_MS while scanning (slower with reduced motion). */
export const SCAN_TICK_MS = 300;
const SCAN_TICK_REDUCED_MS = 1200;
/** How long a found blunder holds the board. */
const BLUNDER_HOLD_MS = 1400;
/** Skip the first plies of a fetched game: opening positions all look alike. */
const MIN_FLASH_PLY = 10;

interface Frame {
  fen: string;
  lastMove: [Key, Key] | null;
  blunder: ScanBlunder | null;
}

function uciPair(uci: string | null | undefined): [Key, Key] | null {
  if (!uci || uci.length < 4) return null;
  return [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key];
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The onboarding scan: while games import and the engine hunts, the board
 * flashes a position from the player's own games every 300 ms (the fetched
 * games first, then whatever the analysis is evaluating). Each blunder found
 * stops the board on it with the played move in red, then drops into the
 * strip below.
 */
export function ScanBoard({ active }: { active: boolean }) {
  const t = useT();
  const [frame, setFrame] = useState<Frame | null>(null);
  const holdUntil = useRef(0);
  const parsed = useRef(new Map<string, { fen: string; uci: string | null }[]>());
  const blunders = useScanFeedStore((s) => s.blunders);
  const blunderSeq = useScanFeedStore((s) => s.blunderSeq);
  const reduced = useMemo(prefersReducedMotion, []);

  // A position from a fetched game, for before the engine starts.
  const randomFetchedFrame = (): Frame | null => {
    const pgns = useScanFeedStore.getState().fetchedPgns;
    if (pgns.length === 0) return null;
    const pgn = pgns[Math.floor(Math.random() * pgns.length)];
    let plies = parsed.current.get(pgn);
    if (!plies) {
      try {
        plies = parseGame(pgn).map((p) => ({ fen: p.fen, uci: p.uciMove }));
      } catch {
        plies = [];
      }
      parsed.current.set(pgn, plies);
    }
    if (plies.length <= MIN_FLASH_PLY) return null;
    const i = MIN_FLASH_PLY + Math.floor(Math.random() * (plies.length - MIN_FLASH_PLY));
    return { fen: plies[i].fen, lastMove: uciPair(plies[i - 1]?.uci), blunder: null };
  };

  // The ticker: the analysis position when there is one, else a fetched game's.
  useEffect(() => {
    if (!active) return;
    const tick = () => {
      if (Date.now() < holdUntil.current) return;
      const s = useScanFeedStore.getState();
      const next: Frame | null = s.fen
        ? { fen: s.fen, lastMove: uciPair(s.lastMove), blunder: null }
        : randomFetchedFrame();
      if (next) setFrame((cur) => (cur?.fen === next.fen ? cur : next));
    };
    tick();
    const id = window.setInterval(tick, reduced ? SCAN_TICK_REDUCED_MS : SCAN_TICK_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reduced]);

  // A new blunder holds the board on it.
  const seenSeq = useRef(blunderSeq);
  useEffect(() => {
    if (blunderSeq === seenSeq.current) return;
    seenSeq.current = blunderSeq;
    const b = useScanFeedStore.getState().blunders[0];
    if (!b) return;
    holdUntil.current = Date.now() + BLUNDER_HOLD_MS;
    setFrame({ fen: b.fen, lastMove: null, blunder: b });
  }, [blunderSeq]);

  const config = useMemo(() => {
    const shapes: DrawShape[] = [];
    const played = frame?.blunder ? uciPair(frame.blunder.playedMove) : null;
    if (played) shapes.push({ orig: played[0], dest: played[1], brush: 'red' });
    return {
      fen: frame?.fen ?? 'start',
      orientation: frame?.blunder?.side ?? 'white',
      viewOnly: true,
      coordinates: false,
      animation: { enabled: !reduced, duration: 120 },
      highlight: { lastMove: true, check: true },
      lastMove: frame?.lastMove ?? undefined,
      drawable: { enabled: false, autoShapes: shapes },
    };
  }, [frame, reduced]);

  const holding = !!frame?.blunder;

  return (
    <section className="w-full mb-6 flex flex-col items-center gap-3" data-testid="scan-board">
      <div
        className={clsx(
          'relative w-full max-w-[22rem] aspect-square border-2 border-text-primary shadow-card transition-transform',
          holding && 'scan-hit',
        )}
      >
        <div className="absolute inset-0 pointer-events-none">
          <ChessgroundReact config={config} />
        </div>
      </div>
      <p className="font-mono text-xs uppercase tracking-tight text-text-primary h-4" aria-live="polite" data-testid="scan-caption">
        {holding && frame?.blunder
          ? t('onboarding.scan.found', { move: frame.blunder.moveNumber, pct: Math.round(frame.blunder.swing) })
          : active
            ? t('onboarding.scan.scanning')
            : null}
      </p>
      {blunders.length > 0 && (
        <ul className="flex w-full max-w-[22rem] flex-wrap justify-center gap-2" data-testid="scan-strip">
          {blunders.map((b) => (
            <li key={b.key} className="scan-pop w-14 border-2 border-text-primary">
              <MiniBoard fen={b.fen} orientation={b.side} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
