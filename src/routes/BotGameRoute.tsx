import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Chess, type Move } from 'chess.js';
import clsx from 'clsx';
import { BOTS, botById, HERO, heroQuote, isBotUnlocked, quote, type Bot, type QuoteKind } from '../bots/roster';
import { chooseBotMove, preloadNet } from '../bots/maiaEngine';
import { applyPremove } from '../bots/premove';
import { useBotProgress } from '../hooks/useBotProgress';
import { useSupporter } from '../hooks/useSupporter';
import { useAuth } from '../auth/useAuth';
import { BoardPanel, type BoardMove } from '../components/BoardPanel';
import { BotPortrait, type Expression, type PortraitId } from '../components/bots/BotPortrait';
import { BackLink } from '../components/BackLink';
import { recordBotGame, type RecordedBotGame } from '../services/db/bots';
import { analyzeGames } from '../services/analysisService';
import { getStockfish } from '../hooks/useStockfish';
import { playSound } from '../lib/sounds';
import { loginUrlWithNext } from '../lib/nextPath';
import { trackCtaClick } from '../services/funnelService';

type Stage = 'intro' | 'playing' | 'over';
type Result = 'win' | 'loss' | 'draw';
type ColorPick = 'white' | 'black' | 'random';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** The bot "thinks" for a human-feeling beat, longer when the position is busy. */
const THINK_MIN_MS = 550;
const THINK_MAX_MS = 1500;
/** Draw offers before this many plies are declined outright. */
const DRAW_MIN_PLIES = 30;
/** The bot takes a draw when the engine calls it level within this (centipawns). */
const DRAW_LEVEL_CP = 60;
/** A premove waits this long after the bot's move lands, so its animation shows. */
const PREMOVE_DELAY_MS = 150;

interface Speech {
  text: string;
  expr: Expression;
  key: number;
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * /play/:botId — a game against one villain (Maia net + style). Untimed,
 * free takebacks, offer a draw or resign. The villain reacts in a speech
 * bubble; the finished game is recorded (bots.recordGame), analysed for
 * blunders like any synced game, and can be reviewed. The result is a popup
 * over the board; the bubble, board and controls fit a phone screen.
 *
 * Signed out, a guest plays the first two villains: nothing is recorded and
 * the result popup asks them to sign up instead.
 */
export function BotGameRoute() {
  const { botId = '' } = useParams();
  const { user } = useAuth();
  const guest = !user;
  const bot = botById(botId);
  const progress = useBotProgress();
  const supporter = useSupporter();
  if (!bot) return <Navigate to="/play" replace />;
  if (!guest && (progress.isPending || supporter.isPending)) return <div className="mx-auto max-w-4xl" aria-busy="true" />;
  const beaten = new Set(guest ? [] : progress.data?.beaten ?? []);
  if (!isBotUnlocked(bot.id, beaten, !guest && supporter.isSupporter)) return <Navigate to="/play" replace />;
  return <BotGame key={bot.id} bot={bot} beatenBefore={beaten.has(bot.id)} guest={guest} />;
}

function BotGame({ bot, beatenBefore, guest }: { bot: Bot; beatenBefore: boolean; guest: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const [stage, setStage] = useState<Stage>('intro');
  const [pick, setPick] = useState<ColorPick>('white');
  const [userColor, setUserColor] = useState<'white' | 'black'>('white');
  const chess = useRef(new Chess());
  const [fens, setFens] = useState<string[]>(() => [new Chess().fen()]);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [thinking, setThinking] = useState(false);
  const [speech, setSpeech] = useState<Speech>({ text: quote(bot, 'greet'), expr: 'smug', key: 0 });
  const [result, setResult] = useState<Result | null>(null);
  const [recorded, setRecorded] = useState<RecordedBotGame | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [drawPending, setDrawPending] = useState(false);
  const [showResult, setShowResult] = useState(false);
  // Queued while the bot thinks; played (or dropped if illegal) on our turn.
  const [premove, setPremove] = useState<BoardMove | null>(null);
  const turnToken = useRef(0);
  const movesRef = useRef<HTMLOListElement>(null);

  // Fetch the net while the intro is on screen.
  useEffect(() => {
    void preloadNet(bot.net).catch(() => {});
  }, [bot.net]);

  const say = useCallback((kind: QuoteKind | string, expr: Expression, literal = false) => {
    setSpeech((s) => ({ text: literal ? kind : quote(bot, kind as QuoteKind), expr, key: s.key + 1 }));
  }, [bot]);

  const fen = fens[fens.length - 1];
  const sans = useMemo(() => chess.current.history(), [fens]); // eslint-disable-line react-hooks/exhaustive-deps
  const userTurn = stage === 'playing' && !thinking && (chess.current.turn() === 'w') === (userColor === 'white');

  const finish = useCallback(
    async (r: Result) => {
      turnToken.current++;
      setPremove(null);
      setResult(r);
      setStage('over');
      setShowResult(true);
      setThinking(false);
      if (r === 'win') {
        say('loss', 'shocked');
        playSound('achievement');
      } else if (r === 'loss') {
        say('win', 'smug');
        playSound('incorrect');
      } else {
        say('draw', 'neutral');
      }
      // A guest's game isn't saved: the popup asks them to sign up.
      if (guest) return;
      try {
        const rec = await recordBotGame({
          botId: bot.id,
          userColor,
          result: r,
          moves: chess.current.pgn(),
          playerName: profile?.lichessUsername || profile?.chesscomUsername || profile?.displayName || 'You',
        });
        setRecorded(rec);
        void queryClient.invalidateQueries({ queryKey: ['bots'] });
        void queryClient.invalidateQueries({ queryKey: ['games'] });
        // Its blunders join the training queue, like any synced game.
        void analyzeGames([rec.gameId], null)
          .then(() => queryClient.invalidateQueries({ queryKey: ['blunders'] }))
          .catch((err) => console.warn('[bots] analysis failed', err));
      } catch (err) {
        console.warn('[bots] record failed', err);
        setRecordError("Couldn't save this game. Your result still counts here.");
      }
    },
    [bot.id, guest, profile, queryClient, say, userColor],
  );

  const afterMove = useCallback(
    (m: Move, byBot: boolean) => {
      setFens((f) => [...f, chess.current.fen()]);
      setLastMove([m.from, m.to]);
      const c = chess.current;
      if (c.isGameOver()) {
        if (c.isCheckmate()) {
          // The side to move is mated.
          const userMated = (c.turn() === 'w') === (userColor === 'white');
          void finish(userMated ? 'loss' : 'win');
        } else {
          void finish('draw');
        }
        return;
      }
      const big = m.captured ? VALUE[m.captured] >= 3 : false;
      if (byBot && m.san.includes('+')) say('check', 'smug');
      else if (byBot && big) say('botCapture', 'smug');
      else if (!byBot && big) say('yourCapture', 'shocked');
    },
    [finish, say, userColor],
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
    void Promise.all([chooseBotMove(bot.net, bot.style, fens, c), delay(think)])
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
          say(`${bot.name} lost the thread. Try again in a moment.`, 'neutral', true);
        }
      });
  }, [stage, fens, userColor, bot, afterMove, say]);

  const start = () => {
    const color = pick === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : pick;
    chess.current = new Chess();
    setUserColor(color);
    setFens([chess.current.fen()]);
    setLastMove(null);
    setResult(null);
    setRecorded(null);
    setRecordError(null);
    setShowResult(false);
    setPremove(null);
    setStage('playing');
    say('greet', 'smug');
  };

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
  // a dragged move (sounds, game-over, recording), or drop it silently when
  // the reply made it illegal.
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
    if (!userTurn || c.history().length < 2) return;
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
      say("A draw? We've barely started.", 'smug', true);
      return;
    }
    setDrawPending(true);
    try {
      const sf = await getStockfish();
      const ev = await sf.evaluatePositionFull(c.fen(), 10);
      if (Math.abs(ev.scoreCp) <= DRAW_LEVEL_CP) await finish('draw');
      else say('No deal. I like my chances.', 'smug', true);
    } finally {
      setDrawPending(false);
    }
  };

  // The phone's move list is one line: keep the latest move in view.
  useEffect(() => {
    const el = movesRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [sans.length]);

  // Escape closes the result popup (the final position stays on the board).
  useEffect(() => {
    if (!showResult) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowResult(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showResult]);

  const idx = BOTS.findIndex((b) => b.id === bot.id);
  const unlockedBot = recorded?.unlocked ? botById(recorded.unlocked) : null;

  // ---- Intro panel ----
  if (stage === 'intro') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5" data-testid="bot-intro">
        <BackLink to="/play" label="Checkham City" />
        <section className="relative overflow-hidden border-2 border-text-primary bg-surface p-5 shadow-card">
          <div className="halftone absolute inset-0 opacity-50" aria-hidden />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start">
            <BotPortrait id={bot.id as PortraitId} expr="smug" className="h-40 w-40 shrink-0 self-center" title={bot.name} />
            <div className="flex flex-col gap-3">
              <span className="font-mono text-xs uppercase tracking-tight text-gold-dark">
                Villain {idx + 1} of {BOTS.length} · plays like {bot.elo}
              </span>
              <h1 className="heading-xl">{bot.name}</h1>
              <p className="speech speech-in ml-3 p-3 text-text-primary" data-testid="bot-intro-text">
                {bot.intro}
              </p>
            </div>
          </div>
        </section>
        <section className="card flex flex-col gap-4">
          <span className="label">Play as</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup">
            {(['white', 'black', 'random'] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={pick === c}
                onClick={() => setPick(c)}
                className={clsx('h-10 border-2 border-text-primary font-mono text-xs uppercase', pick === c ? 'bg-text-primary text-bg' : 'bg-surface')}
                data-testid={`pick-${c}`}
              >
                {c}
              </button>
            ))}
          </div>
          <button type="button" className="btn-primary" onClick={start} data-testid="bot-start">
            {beatenBefore ? 'Rematch' : `Face ${bot.name}`}
          </button>
        </section>
      </div>
    );
  }

  // ---- Game ----
  // Phone: bubble, board, controls stacked to fit one screen (the board gives
  // way on short screens). Desktop: the board left, bubble + controls right.
  const over = stage === 'over';
  return (
    <div
      className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:gap-y-4"
      data-testid="bot-game"
    >
      <div className="card flex items-start gap-3 p-3 lg:col-start-2 lg:row-start-1 lg:self-start lg:p-4" data-testid="bot-speech">
        <BotPortrait id={bot.id as PortraitId} expr={speech.expr} className="h-14 w-14 shrink-0 lg:h-20 lg:w-20" title={bot.name} />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="label">{bot.name}</span>
          <p key={speech.key} className="speech speech-in ml-3 px-3 py-2 text-sm text-text-primary" data-testid="bot-quote">
            {thinking ? 'Thinking…' : speech.text}
          </p>
        </div>
      </div>

      <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="mx-auto w-full max-w-[calc(100dvh-22rem)] lg:max-w-none">
          <BoardPanel
            fen={fen}
            orientation={userColor}
            movableFor={stage === 'playing' ? userColor : null}
            lastMove={lastMove}
            onMove={onMove}
            premovable
            premove={premove}
            onPremove={setPremove}
          />
          <div className="mt-1 flex h-7 items-center justify-between gap-2 text-sm text-text-primary" data-testid="bot-status" aria-live="polite">
            {over ? null : thinking ? (
              <span className="flex items-center gap-2" data-testid="bot-thinking">
                <span className="flex gap-1" aria-hidden>
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold-dark" style={{ animationDelay: `${i * 200}ms` }} />
                  ))}
                </span>
                {bot.name} is thinking…
              </span>
            ) : userTurn ? (
              <span>Your move</span>
            ) : (
              <span />
            )}
            {!over && premove && (
              <span className="flex items-center gap-2" data-testid="bot-premove">
                <span className="font-mono text-xs">
                  Premove {premove.from}-{premove.to}
                </span>
                <button
                  type="button"
                  className="btn-outline h-7 px-2 text-xs"
                  onClick={() => setPremove(null)}
                  data-testid="bot-premove-cancel"
                >
                  Cancel
                </button>
              </span>
            )}
          </div>
        </div>
      </div>

      <section className="card flex flex-col gap-3 p-3 lg:col-start-2 lg:row-start-2 lg:self-start lg:p-4" data-testid="bot-controls">
        <ol
          ref={movesRef}
          className="flex min-h-5 flex-nowrap gap-x-3 overflow-x-auto whitespace-nowrap font-mono text-sm lg:max-h-48 lg:flex-wrap lg:gap-y-1 lg:overflow-y-auto lg:whitespace-normal"
          data-testid="bot-moves"
        >
          {sans.map((san, i) =>
            i % 2 === 0 ? (
              <li key={i} className="shrink-0">
                <span className="text-gold-dark">{i / 2 + 1}.</span> {san} {sans[i + 1] ?? ''}
              </li>
            ) : null,
          )}
        </ol>
        {over ? (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" className="btn-primary h-9 px-2 text-xs" onClick={() => setShowResult(true)} data-testid="bot-show-result">
              Result
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={start}>
              Rematch
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={() => navigate('/play')}>
              The city
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={takeBack} disabled={!userTurn || sans.length < 2} data-testid="bot-takeback">
              Take back
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={() => void offerDraw()} disabled={!userTurn || drawPending} data-testid="bot-draw">
              Draw?
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={() => void finish('loss')} data-testid="bot-resign">
              Resign
            </button>
          </div>
        )}
      </section>

      {over && result && showResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Game result"
          onClick={() => setShowResult(false)}
          data-testid="bot-result-popup"
        >
          <section
            className="card relative flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto p-4 sm:p-6"
            onClick={(e) => e.stopPropagation()}
            data-testid="bot-result"
            data-result={result}
          >
            <div className="flex items-center gap-3">
              <BotPortrait id="bishopman" expr={result === 'win' ? 'smug' : result === 'loss' ? 'shocked' : 'neutral'} className="h-16 w-16 shrink-0" title={HERO.name} />
              <div className="flex flex-col">
                <h2 className="heading-lg">{result === 'win' ? 'You win' : result === 'loss' ? `${bot.name} wins` : 'Draw'}</h2>
                <span className="text-sm text-text-primary">{HERO.name}: “{heroQuote(result)}”</span>
              </div>
            </div>
            {recorded?.firstWin && (
              <p className="speech ml-3 p-3 text-sm text-text-primary" data-testid="bot-defeat">
                {bot.defeat}
              </p>
            )}
            {unlockedBot && (
              <div className="flex items-center gap-3 border-2 border-gold-dark bg-surface-3 p-3" data-testid="bot-unlocked">
                <BotPortrait id={unlockedBot.id as PortraitId} expr="smug" className="h-12 w-12 shrink-0" title={unlockedBot.name} />
                <span className="text-sm">
                  <span className="font-semibold">Unlocked:</span> {unlockedBot.name}
                </span>
              </div>
            )}
            {guest && (
              <div className="flex flex-col gap-3 border-2 border-gold-dark bg-surface-3 p-3" data-testid="bot-guest-cta">
                <p className="text-sm text-text-primary">Sign up to save this game, find its blunders and unlock the next villain.</p>
                <Link to={loginUrlWithNext('/play')} className="btn-primary" onClick={() => trackCtaClick('bot_result')} data-testid="bot-guest-signup">
                  Sign up
                </Link>
              </div>
            )}
            {recordError && <p className="text-sm text-incorrect">{recordError}</p>}
            {recorded && (
              <Link to={`/review/${recorded.gameId}`} className="btn-primary" data-testid="bot-review">
                Review this game
              </Link>
            )}
            {unlockedBot && (
              <button type="button" className="btn-outline" onClick={() => navigate(`/play/${unlockedBot.id}`)}>
                Face {unlockedBot.name}
              </button>
            )}
            <button type="button" className="btn-outline" onClick={start} data-testid="bot-rematch">
              Rematch
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-outline px-2" onClick={() => setShowResult(false)} data-testid="bot-see-board">
                See the board
              </button>
              <button type="button" className="btn-outline px-2" onClick={() => navigate('/play')}>
                Back to the city
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
