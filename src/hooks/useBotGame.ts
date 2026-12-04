import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import { applyPremove } from '../bots/premove';
import { getStockfish } from './useStockfish';
import type { BoardMove } from '../components/BoardPanel';
import type { QuoteKind } from '../bots/roster';

export type BotGameStage = 'intro' | 'playing' | 'over';
export type BotGameResult = 'win' | 'loss' | 'draw';
export type Side = 'white' | 'black';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** The bot "thinks" for a human-feeling beat. */
const THINK_MIN_MS = 550;
const THINK_MAX_MS = 1500;
/** Draw offers before this many plies are declined outright. */
const DRAW_MIN_PLIES = 30;
/** The bot takes a draw when the engine calls it level within this (centipawns). */
const DRAW_LEVEL_CP = 60;
/** A premove waits this long after the bot's move lands, so its animation shows. */
const PREMOVE_DELAY_MS = 150;

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export interface BotGameOptions {
  /** The bot's reply as UCI for the current position (`fens` from the start). */
  chooseMove: (fens: string[], chess: Chess) => Promise<string>;
  /** A moment the bot reacts to (check, captures). */
  onReact: (kind: Extract<QuoteKind, 'check' | 'botCapture' | 'yourCapture'>) => void;
  /** A line the bot says verbatim (draw offers, errors). */
  onLine: (text: string, expr: 'smug' | 'neutral') => void;
  /** The game ended: speech, sounds, recording. */
  onFinish: (result: BotGameResult, game: { pgn: string; userColor: Side }) => void;
  /** Lets the player take moves back (Checkham; never in a story duel). */
  allowTakeBack: boolean;
  botName: string;
}

/**
 * The game loop shared by both Play pathways (Checkham City and The Lord of
 * the Board): untimed, the bot replies after a human-feeling pause, premoves,
 * draw offers judged by the engine, resign. The screens own the speech,
 * recording and layout.
 */
export function useBotGame(opts: BotGameOptions) {
  const [stage, setStage] = useState<BotGameStage>('intro');
  const [userColor, setUserColor] = useState<Side>('white');
  const chess = useRef(new Chess());
  const [fens, setFens] = useState<string[]>(() => [new Chess().fen()]);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [thinking, setThinking] = useState(false);
  const [result, setResult] = useState<BotGameResult | null>(null);
  const [drawPending, setDrawPending] = useState(false);
  // Queued while the bot thinks; played (or dropped if illegal) on our turn.
  const [premove, setPremove] = useState<BoardMove | null>(null);
  const turnToken = useRef(0);
  // The latest callbacks, so effects never restart because a screen re-rendered.
  const o = useRef(opts);
  o.current = opts;

  const fen = fens[fens.length - 1];
  const sans = useMemo(() => chess.current.history(), [fens]); // eslint-disable-line react-hooks/exhaustive-deps
  const userTurn = stage === 'playing' && !thinking && (chess.current.turn() === 'w') === (userColor === 'white');

  const finish = useCallback(
    (r: BotGameResult) => {
      turnToken.current++;
      setPremove(null);
      setResult(r);
      setStage('over');
      setThinking(false);
      o.current.onFinish(r, { pgn: chess.current.pgn(), userColor });
    },
    [userColor],
  );

  const afterMove = useCallback(
    (m: Move, byBot: boolean) => {
      setFens((f) => [...f, chess.current.fen()]);
      setLastMove([m.from, m.to]);
      const c = chess.current;
      if (c.isGameOver()) {
        if (c.isCheckmate()) {
          const userMated = (c.turn() === 'w') === (userColor === 'white');
          finish(userMated ? 'loss' : 'win');
        } else {
          finish('draw');
        }
        return;
      }
      const big = m.captured ? VALUE[m.captured] >= 3 : false;
      if (byBot && m.san.includes('+')) o.current.onReact('check');
      else if (byBot && big) o.current.onReact('botCapture');
      else if (!byBot && big) o.current.onReact('yourCapture');
    },
    [finish, userColor],
  );

  // The bot's turn.
  useEffect(() => {
    if (stage !== 'playing') return;
    const c = chess.current;
    const botsTurn = (c.turn() === 'w') !== (userColor === 'white');
    if (!botsTurn || c.isGameOver()) return;
    const token = ++turnToken.current;
    setThinking(true);
    const think = THINK_MIN_MS + Math.random() * (THINK_MAX_MS - THINK_MIN_MS);
    void Promise.all([o.current.chooseMove(fens, c), delay(think)])
      .then(([uci]) => {
        if (token !== turnToken.current) return;
        const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        setThinking(false);
        afterMove(m, true);
      })
      .catch((err) => {
        console.warn('[bots] move failed', err);
        if (token === turnToken.current) {
          setThinking(false);
          o.current.onLine(`${o.current.botName} lost the thread. Try again in a moment.`, 'neutral');
        }
      });
  }, [stage, fens, userColor, afterMove]);

  const start = useCallback((color: Side) => {
    turnToken.current++;
    chess.current = new Chess();
    setUserColor(color);
    setFens([chess.current.fen()]);
    setLastMove(null);
    setResult(null);
    setPremove(null);
    setThinking(false);
    setStage('playing');
  }, []);

  const onMove = (mv: BoardMove) => {
    if (!userTurn) return;
    // A move made by hand replaces any premove still waiting to fire.
    setPremove(null);
    let m: Move;
    try {
      m = chess.current.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? 'q' });
    } catch {
      setFens((f) => [...f]); // snap the piece back
      return;
    }
    afterMove(m, false);
  };

  // The bot's move landed: play the queued premove through the same path as
  // a dragged move, or drop it silently when the reply made it illegal.
  useEffect(() => {
    if (!premove || !userTurn) return;
    const id = window.setTimeout(() => {
      setPremove(null);
      const m = applyPremove(chess.current, premove, userColor);
      if (m) afterMove(m, false);
    }, PREMOVE_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [premove, userTurn, userColor, afterMove]);

  const takeBack = () => {
    const c = chess.current;
    setPremove(null);
    if (!o.current.allowTakeBack || !userTurn || c.history().length < 2) return;
    c.undo();
    c.undo();
    setFens((f) => f.slice(0, -2));
    const prev = c.history({ verbose: true }).at(-1);
    setLastMove(prev ? [prev.from, prev.to] : null);
  };

  const offerDraw = async () => {
    if (!userTurn || drawPending) return;
    const c = chess.current;
    if (c.history().length < DRAW_MIN_PLIES) {
      o.current.onLine("A draw? We've barely started.", 'smug');
      return;
    }
    setDrawPending(true);
    try {
      const sf = await getStockfish();
      const ev = await sf.evaluatePositionFull(c.fen(), 10);
      if (Math.abs(ev.scoreCp) <= DRAW_LEVEL_CP) finish('draw');
      else o.current.onLine('No deal. I like my chances.', 'smug');
    } finally {
      setDrawPending(false);
    }
  };

  return {
    stage,
    userColor,
    fen,
    fens,
    sans,
    lastMove,
    thinking,
    userTurn,
    result,
    premove,
    setPremove,
    drawPending,
    start,
    onMove,
    takeBack,
    offerDraw,
    resign: () => finish('loss'),
  };
}
