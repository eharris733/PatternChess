import { useEffect, useMemo, useRef, useState } from 'react';
import { findReviewBrilliancies } from '../review/brilliancies';
import { BRILLIANT_BRUSH, GREAT_BRUSH } from '../review/moveClassStyle';
import { clearReviewBrilliancies, upsertBrilliancies } from '../services/db/brilliancies';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chess } from 'chess.js';
import clsx from 'clsx';
import type { DrawShape } from 'chessground/draw';
import { getGame } from '../services/db/games';
import { getBlundersForGames, insertBlunders } from '../services/db/blunders';
import { getReview, saveReview, type ReviewAnswer } from '../services/db/reviews';
import { buildReviewPlies, judgeAlternative, REVIEW_DEPTH } from '../review/buildReview';
import {
  asksForAlternative,
  betterMessage,
  canSaveToTraining,
  classifyReviewMove,
  evalSeries,
  gameAccuracy,
  pickKeyMoves,
  plyLoss,
  moveQualityLabel,
  evalChangeText,
  REVIEW_CLASSES,
  REVIEW_CLASS_LABEL,
  revealLine,
  scoreAnswer,
  trainingRowForPly,
  type KeyMove,
  type ReviewClass,
  type ReviewPly,
} from '../review/reviewLogic';
import { addMove, createTree, mainNodeId, type MoveTree } from '../review/moveTree';
import { detectMotifs } from '../chess/motifs';
import { isBotGame } from '../models/gameRecord';
import { BoardPanel, type BoardMove } from '../components/BoardPanel';
import { BackLink } from '../components/BackLink';
import { ProgressBar } from '../components/ProgressBar';
import { CheckIcon } from '../components/icons/CheckIcon';
import { CLASS_COLOR, FeedbackSheet, lineSan, MoveTreeList, ReviewBoard, uciShape } from '../components/review/AnalysisBoard';
import { playSound } from '../lib/sounds';

type Stage = 'preparing' | 'question' | 'better' | 'reveal' | 'summary';

function moveLabel(p: ReviewPly): string {
  const n = Math.floor(p.index / 2) + 1;
  return p.mover === 'white' ? `${n}. ${p.san}` : `${n}… ${p.san}`;
}

function sanOf(fen: string, uci: string | null): string | null {
  return uci ? lineSan(fen, [uci], 1)[0] ?? null : null;
}

/**
 * /review/:gameId — the question-led review. Before any engine line, you
 * judge five key moves ("Brilliant or blunder?"); when you call your own move
 * bad you also play what you'd play instead. Each verdict pops up over the
 * board, which turns into an analysis board: play any move to branch a line,
 * step through, switch the engine on. Then the full review: eval graph,
 * accuracy, every move classified, saving positions to training.
 */
export function GameReviewRoute() {
  const { gameId = '' } = useParams();
  const navigate = useNavigate();
  // ?ply=N (a Brilliant / Great link, audit 3.11): open the full review at that move, past the quiz.
  const [search] = useSearchParams();
  const plyParam = search.get('ply');
  const startPly = plyParam != null && /^\d+$/.test(plyParam) ? Number(plyParam) : null;
  const queryClient = useQueryClient();
  const gameQuery = useQuery({ queryKey: ['games', 'one', gameId], queryFn: () => getGame(gameId), enabled: !!gameId });
  const savedQuery = useQuery({ queryKey: ['reviews', gameId], queryFn: () => getReview(gameId), enabled: !!gameId });
  const game = gameQuery.data;
  const userColor: 'white' | 'black' = game?.userColor ?? 'white';
  const botGame = game ? isBotGame(game) : false;

  const [plies, setPlies] = useState<ReviewPly[] | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('preparing');
  const [qi, setQi] = useState(0);
  const [answers, setAnswers] = useState<ReviewAnswer[]>([]);
  const [judging, setJudging] = useState(false);
  const [betterFen, setBetterFen] = useState<string | null>(null);
  const [betterResult, setBetterResult] = useState<{ text: string; ok: boolean; uci: string } | null>(null);
  const [tree, setTree] = useState<MoveTree | null>(null);
  const [cursor, setCursor] = useState<string>('root');
  const [engineOn, setEngineOn] = useState(false);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [savedFens, setSavedFens] = useState<Set<string>>(new Set());
  const [savingFen, setSavingFen] = useState<string | null>(null);
  const savedOnce = useRef(false);

  useEffect(() => {
    if (!game?.pgn) return;
    const signal = { cancelled: false };
    buildReviewPlies(game.pgn, (done, total) => setProgress({ done, total }), signal)
      .then((p) => {
        setPlies(p);
        // Keep this game's Brilliant / Great moves in the Vault (best-effort).
        if (game.userColor && p.length > 0) {
          const found = findReviewBrilliancies(gameId, p, game.userColor);
          void clearReviewBrilliancies(gameId)
            .then(() => upsertBrilliancies(found))
            .then(() => queryClient.invalidateQueries({ queryKey: ['brilliancies'] }))
            .catch(() => {});
        }
        if (p.length > 0) {
          setTree(createTree(p[0].fenBefore, p.map((x) => ({ uci: x.uci, san: x.san, fen: x.fenAfter }))));
          setCursor(mainNodeId(startPly != null && startPly < p.length ? startPly + 1 : p.length));
        }
      })
      .catch((err) => {
        if (!signal.cancelled) setError(err instanceof Error ? err.message : 'Analysis failed');
      });
    return () => {
      signal.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.pgn]);

  // Once the engine pass is done and the saved review has loaded (either may
  // finish first): a game reviewed before opens on its summary.
  useEffect(() => {
    if (stage !== 'preparing' || !plies || savedQuery.isPending) return;
    setStage(savedQuery.data || (startPly != null && startPly < plies.length) ? 'summary' : 'question');
  }, [stage, plies, savedQuery.isPending, savedQuery.data, startPly]);

  const keys: KeyMove[] = useMemo(
    () => (plies ? pickKeyMoves(plies, userColor, { onlyMine: botGame }) : []),
    [plies, userColor, botGame],
  );
  const verdicts = useMemo(() => (plies ? plies.map((p) => (p.book ? null : classifyReviewMove(p))) : []), [plies]);
  const classOf = (id: string): ReviewClass | null => {
    const n = tree?.nodes[id];
    return n?.main && n.ply > 0 ? verdicts[n.ply - 1] ?? null : null;
  };
  const key = keys[qi];
  const answer = answers.find((a) => a.ply === key?.ply.index);
  const done = savedQuery.data?.answers ?? answers;
  const score = done.reduce((s, a) => s + scoreAnswer(a.answer, a.verdict), 0);
  const exact = done.filter((a) => a.answer === a.verdict).length;
  const maxScore = keys.length * 2;

  // Save once the last answer is in.
  useEffect(() => {
    if (stage !== 'summary' || savedOnce.current || savedQuery.data || answers.length === 0) return;
    savedOnce.current = true;
    void saveReview(gameId, answers, score, maxScore)
      .then(() => queryClient.invalidateQueries({ queryKey: ['reviews'] }))
      .catch((err) => console.warn('[review] save failed', err));
  }, [stage, answers, score, maxScore, gameId, queryClient, savedQuery.data]);

  const mistakesQuery = useQuery({
    queryKey: ['blunders', 'forGames', [gameId]],
    queryFn: () => getBlundersForGames([gameId]),
    enabled: !!plies,
  });
  const inTraining = useMemo(() => {
    const s = new Set(savedFens);
    for (const b of mistakesQuery.data ?? []) s.add(b.fen);
    return s;
  }, [mistakesQuery.data, savedFens]);

  const saveToTraining = async (p: ReviewPly) => {
    if (savingFen) return;
    setSavingFen(p.fenBefore);
    try {
      const row = trainingRowForPly(p, gameId, REVIEW_DEPTH, new Date().toISOString());
      const motifs = detectMotifs({
        fen: row.fen,
        playedMove: row.played_move,
        solutionPv: row.solution_line.pv,
        playedRefutationPv: row.solution_line.playedPv,
        evalBefore: row.eval_before,
        evalAfter: row.eval_after,
      });
      await insertBlunders([{ ...row, motifs }], { revive: true });
      setSavedFens((s) => new Set(s).add(p.fenBefore));
      playSound('correct');
      void queryClient.invalidateQueries({ queryKey: ['blunders'] });
    } catch (err) {
      console.warn('[review] save to training failed', err);
    } finally {
      setSavingFen(null);
    }
  };

  const pickAnswer = (c: ReviewClass) => {
    if (!key) return;
    const correct = c === key.verdict;
    playSound(correct ? 'correct' : scoreAnswer(c, key.verdict) === 1 ? 'move' : 'incorrect');
    setAnswers((a) => [...a.filter((x) => x.ply !== key.ply.index), { ply: key.ply.index, answer: c, verdict: key.verdict, better: null }]);
    setBetterFen(null);
    setBetterResult(null);
    if (asksForAlternative(key, c)) setStage('better');
    else openReveal(key);
  };

  const openReveal = (k: KeyMove) => {
    setCursor(mainNodeId(k.ply.index));
    setSheetCollapsed(false);
    setStage('reveal');
  };

  const onBetterMove = async (mv: BoardMove) => {
    if (!key || judging || !tree) return;
    const chess = new Chess(key.ply.fenBefore);
    let uci: string;
    let san: string;
    try {
      const m = chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? 'q' });
      uci = m.from + m.to + (m.promotion ?? '');
      san = m.san;
    } catch {
      return;
    }
    setBetterFen(chess.fen());
    setJudging(true);
    try {
      const j = await judgeAlternative(key.ply, uci, chess.fen());
      playSound(j.ok ? 'correct' : 'incorrect');
      setBetterResult({ text: betterMessage(j, san, key.ply.san), ok: j.ok, uci });
      setAnswers((a) => a.map((x) => (x.ply === key.ply.index ? { ...x, better: { uci, ok: j.ok } } : x)));
      // The alternative becomes a line to explore from the position.
      setTree((t) => (t ? addMove(t, mainNodeId(key.ply.index), { uci, san, fen: chess.fen() }).tree : t));
    } finally {
      setJudging(false);
      openReveal(key);
    }
  };

  const next = () => {
    if (qi + 1 < keys.length) {
      setQi(qi + 1);
      setStage('question');
    } else {
      setStage('summary');
      if (plies) setCursor(mainNodeId(plies.length));
      playSound('achievement');
    }
  };

  if (gameQuery.isError) return <ReviewShell><p className="card">That game isn't in your library.</p></ReviewShell>;
  if (error) return <ReviewShell><p className="card">Couldn't analyse this game: {error}</p></ReviewShell>;

  if (stage === 'preparing' || !plies || !game) {
    return (
      <ReviewShell>
        <section className="card mx-auto flex max-w-md flex-col gap-4 text-center" data-testid="review-preparing">
          <h1 className="heading-lg">Getting your review ready</h1>
          <p className="text-text-primary">Five moves from this game, and your call on each before the engine says a word.</p>
          <ProgressBar current={progress.done} total={progress.total || 1} />
          <span className="font-mono text-xs">
            {progress.done}/{progress.total || '…'} positions
          </span>
        </section>
      </ReviewShell>
    );
  }

  const boardProps = tree
    ? {
        tree,
        cursor,
        onCursor: setCursor,
        onTree: (t: MoveTree, id: string) => {
          setTree(t);
          setCursor(id);
        },
        orientation: userColor,
        engineOn,
        onEngineToggle: () => setEngineOn((v) => !v),
      }
    : null;

  if (stage === 'summary') {
    const series = evalSeries(plies);
    const whiteAcc = gameAccuracy(plies, 'white');
    const blackAcc = gameAccuracy(plies, 'black');
    const node = tree?.nodes[cursor];
    const mainIndex = node?.main && node.ply > 0 ? node.ply - 1 : null;
    const shown = mainIndex != null ? plies[mainIndex] : null;
    const myMistakes = (mistakesQuery.data ?? []).filter((b) => b.kind !== 'opening');
    return (
      <ReviewShell>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" data-testid="review-summary">
          <div className="flex flex-col gap-3">
            {boardProps && (
              <ReviewBoard
                {...boardProps}
                shapes={shown && plyLoss(shown) >= 10 && !engineOn ? uciShape(shown.bestMove, 'green') : []}
              />
            )}
            <EvalGraph series={series} cursor={mainIndex} onPick={(i) => setCursor(mainNodeId(i + 1))} />
          </div>
          <aside className="flex flex-col gap-4">
            {shown && (
              <MoveCard
                ply={shown}
                verdict={verdicts[shown.index]}
                mine={shown.mover === userColor}
                canSave={canSaveToTraining(shown, userColor)}
                saved={inTraining.has(shown.fenBefore)}
                saving={savingFen === shown.fenBefore}
                onSave={() => void saveToTraining(shown)}
              />
            )}
            {keys.length > 0 && (
              <section className="card flex flex-col gap-2">
                <span className="label">Your reads</span>
                <span className="heading-lg" data-testid="review-score">
                  You read {exact} of {keys.length} moves right
                </span>
                <span className="font-mono text-sm">
                  {savedQuery.data?.score ?? score}/{savedQuery.data?.max_score ?? maxScore} points
                </span>
              </section>
            )}
            <section className="card grid grid-cols-2 gap-3" data-testid="review-accuracy">
              <div>
                <span className="label">White accuracy</span>
                <div className="font-mono text-2xl">{whiteAcc != null ? `${Math.round(whiteAcc)}%` : '–'}</div>
              </div>
              <div>
                <span className="label">Black accuracy</span>
                <div className="font-mono text-2xl">{blackAcc != null ? `${Math.round(blackAcc)}%` : '–'}</div>
              </div>
            </section>
            {tree && (
              <section className="card flex flex-col gap-2">
                <span className="label">Every move</span>
                <MoveTreeList tree={tree} cursor={cursor} onCursor={setCursor} onTree={boardProps!.onTree} classOf={classOf} />
              </section>
            )}
            {myMistakes.length > 0 && (
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  navigate('/training', {
                    state: { blunderIds: myMistakes.map((b) => b.id), focusLabel: 'This game' },
                  })
                }
                data-testid="review-drill"
              >
                Drill this game's {myMistakes.length} mistake{myMistakes.length === 1 ? '' : 's'}
              </button>
            )}
            <button
              type="button"
              className="btn-outline"
              onClick={() =>
                navigate('/moments', {
                  state: { pgn: game.pgn, from: Math.max(0, (mainIndex ?? 0) - 4), to: (mainIndex ?? 0) + 4, orientation: userColor },
                })
              }
            >
              Make a GIF from here
            </button>
          </aside>
        </div>
      </ReviewShell>
    );
  }

  if (!key) {
    // Too short a game for questions: straight to the review.
    return (
      <ReviewShell>
        <section className="card mx-auto flex max-w-md flex-col gap-4 text-center">
          <h1 className="heading-lg">Not much to review</h1>
          <p>This game was over before it got interesting.</p>
          <button type="button" className="btn-primary" onClick={() => setStage('summary')}>
            See the moves
          </button>
        </section>
      </ReviewShell>
    );
  }

  const p = key.ply;
  const theirs = !key.mine;
  const revealed = stage === 'reveal';
  const beforeId = mainNodeId(p.index);
  const goodVerdict = key.verdict === 'good' || key.verdict === 'great' || key.verdict === 'brilliant';
  const revealShapes: DrawShape[] =
    revealed && cursor === beforeId
      ? [
          ...uciShape(p.uci, key.verdict === 'brilliant' ? BRILLIANT_BRUSH : key.verdict === 'great' ? GREAT_BRUSH : goodVerdict ? 'green' : 'red'),
          ...(p.bestMove && p.bestMove !== p.uci ? uciShape(p.bestMove, 'green') : []),
          ...(betterResult && betterResult.uci !== p.uci && betterResult.uci !== p.bestMove ? uciShape(betterResult.uci, 'blue') : []),
        ]
      : [];
  const bestSan = sanOf(p.fenBefore, p.bestMove);
  return (
    <ReviewShell bottomPad={revealed}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6" data-testid="review-question">
        <div className="flex flex-col gap-2">
          <div className="flex gap-1.5 lg:hidden" aria-hidden>
            {keys.map((k, i) => (
              <span key={k.ply.index} className={clsx('h-2 flex-1 border border-text-primary', i < qi ? 'bg-gold-dark' : i === qi ? 'bg-gold-light' : 'bg-surface-3')} />
            ))}
          </div>
          {revealed && boardProps ? (
            <ReviewBoard {...boardProps} shapes={revealShapes} />
          ) : (
            <BoardPanel
              fen={stage === 'better' ? (betterFen ?? p.fenBefore) : p.fenAfter}
              orientation={userColor}
              movableFor={stage === 'better' && !judging ? p.mover : null}
              lastMove={stage === 'question' ? [p.uci.slice(0, 2), p.uci.slice(2, 4)] : null}
              shapes={stage === 'question' ? uciShape(p.uci, 'blue') : []}
              onMove={stage === 'better' ? (mv) => void onBetterMove(mv) : undefined}
            />
          )}
        </div>
        <aside className="flex flex-col gap-3">
          <div className="hidden gap-1.5 lg:flex" aria-label={`Question ${qi + 1} of ${keys.length}`}>
            {keys.map((k, i) => (
              <span key={k.ply.index} className={clsx('h-2 flex-1 border border-text-primary', i < qi ? 'bg-gold-dark' : i === qi ? 'bg-gold-light' : 'bg-surface-3')} />
            ))}
          </div>
          <section className="card flex flex-col gap-3 p-4 lg:p-6">
            <span className="label">
              {theirs ? 'Your opponent played' : 'You played'} {moveLabel(p)}
            </span>
            {stage === 'question' && (
              <>
                <h1 className="heading-md" data-testid="review-prompt">
                  Brilliant or blunder?
                </h1>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-1" role="group">
                  {REVIEW_CLASSES.map((c) => (
                    <button key={c} type="button" className="btn-outline h-10 justify-start px-3" onClick={() => pickAnswer(c)} data-testid={`answer-${c}`}>
                      {REVIEW_CLASS_LABEL[c]}
                    </button>
                  ))}
                </div>
              </>
            )}
            {stage === 'better' && (
              <>
                <h1 className="heading-md" data-testid="review-better">
                  What would you play instead?
                </h1>
                <p className="text-sm">Play it on the board.</p>
                {judging && <span className="font-mono text-xs">Checking…</span>}
                <button type="button" className="btn-outline" onClick={() => openReveal(key)} disabled={judging}>
                  Skip
                </button>
              </>
            )}
            {revealed && <p className="text-sm">Try your own lines on the board.</p>}
          </section>
          {revealed && tree && boardProps && (
            <section className="card flex flex-col gap-2 p-4">
              <span className="label">Moves</span>
              <MoveTreeList tree={tree} cursor={cursor} onCursor={setCursor} onTree={boardProps.onTree} classOf={classOf} />
            </section>
          )}
        </aside>
      </div>
      {revealed && answer && (
        <FeedbackSheet
          testId="review-reveal"
          collapsed={sheetCollapsed}
          onToggle={() => setSheetCollapsed((v) => !v)}
          title={
            <div className="flex flex-wrap items-center gap-2">
              <span className={clsx('px-2 py-1 font-mono text-sm', CLASS_COLOR[key.verdict])} data-testid="review-verdict">
                {REVIEW_CLASS_LABEL[key.verdict]}
              </span>
              {answer.answer === key.verdict ? (
                <span className="inline-flex items-center gap-1 font-semibold text-correct">
                  <CheckIcon className="h-4 w-4" /> You called it
                </span>
              ) : (
                <span className="text-sm">You said {REVIEW_CLASS_LABEL[answer.answer]}</span>
              )}
            </div>
          }
        >
          <p className="text-sm text-text-primary">
            {revealLine(p, key.verdict, bestSan, key.mine)}
          </p>
          <p className="font-mono text-sm" data-testid="review-eval-change">
            {moveQualityLabel(p, key.verdict)} · Eval {evalChangeText(p)}
          </p>
          {betterResult && (
            <p className={clsx('text-sm', betterResult.ok ? 'text-correct' : 'text-text-primary')} data-testid="review-better-result">
              {betterResult.text}
            </p>
          )}
          <div className="flex gap-2">
            {key.mine && canSaveToTraining(p, userColor) && (
              <SaveButton
                saved={inTraining.has(p.fenBefore)}
                saving={savingFen === p.fenBefore}
                onSave={() => void saveToTraining(p)}
                className="flex-1"
              />
            )}
            <button type="button" className="btn-primary flex-1" onClick={next} data-testid="review-next">
              {qi + 1 < keys.length ? 'Next move' : 'See the full review'}
            </button>
          </div>
        </FeedbackSheet>
      )}
    </ReviewShell>
  );
}

function SaveButton({ saved, saving, onSave, className }: { saved: boolean; saving: boolean; onSave: () => void; className?: string }) {
  if (saved) {
    return (
      <span className={clsx('inline-flex h-11 items-center justify-center gap-1 border-2 border-correct px-3 font-mono text-xs uppercase text-correct', className)} data-testid="review-saved">
        <CheckIcon className="h-4 w-4" /> Saved
      </span>
    );
  }
  return (
    <button type="button" className={clsx('btn-outline px-3', className)} onClick={onSave} disabled={saving} data-testid="review-save">
      {saving ? 'Saving…' : 'Save to training'}
    </button>
  );
}

/** The selected game move: its verdict, the engine's move, and saving the position to training. */
function MoveCard({
  ply,
  verdict,
  mine,
  canSave,
  saved,
  saving,
  onSave,
}: {
  ply: ReviewPly;
  verdict: ReviewClass | null;
  mine: boolean;
  canSave: boolean;
  saved: boolean;
  saving: boolean;
  onSave: () => void;
}) {
  const bestSan = sanOf(ply.fenBefore, ply.bestMove);
  return (
    <section className="card flex flex-col gap-2 p-4" data-testid="review-move-card">
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold">{moveLabel(ply)}</span>
        {verdict ? (
          <span className={clsx('px-2 py-0.5 font-mono text-xs', CLASS_COLOR[verdict])} data-testid="review-move-quality">
            {moveQualityLabel(ply, verdict)}
          </span>
        ) : (
          <span className="px-2 py-0.5 font-mono text-xs">Book</span>
        )}
        <span className="ml-auto text-xs">{mine ? 'You' : 'Opponent'}</span>
      </div>
      {verdict && <p className="text-sm">{revealLine(ply, verdict, bestSan, mine)}</p>}
      <p className="font-mono text-xs" data-testid="review-move-eval">
        Eval {evalChangeText(ply)}
      </p>
      {canSave && <SaveButton saved={saved} saving={saving} onSave={onSave} />}
    </section>
  );
}

function ReviewShell({ children, bottomPad }: { children: React.ReactNode; bottomPad?: boolean }) {
  return (
    <div className={clsx('mx-auto flex max-w-6xl flex-col gap-4', bottomPad && 'pb-72 lg:pb-0')}>
      <BackLink to="/vault?tab=games" label="Your games" />
      {children}
    </div>
  );
}

/** White's winning chances after each move (top = White); click to jump there. */
function EvalGraph({ series, cursor, onPick }: { series: number[]; cursor: number | null; onPick: (i: number) => void }) {
  const W = 600;
  const H = 120;
  if (series.length < 2) return null;
  const x = (i: number) => (i / (series.length - 1)) * W;
  const y = (v: number) => H - (v / 100) * H;
  const line = series.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full border-2 border-text-primary bg-surface-3"
      role="img"
      aria-label="Evaluation graph"
      data-testid="review-graph"
      onClick={(e) => {
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        onPick(Math.round(((e.clientX - r.left) / r.width) * (series.length - 1)));
      }}
    >
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="rgb(var(--surface))" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgb(var(--text-primary))" strokeOpacity="0.25" strokeDasharray="4 4" />
      <path d={line} fill="none" stroke="rgb(var(--text-primary))" strokeWidth="2" />
      {cursor != null && <line x1={x(cursor)} x2={x(cursor)} y1="0" y2={H} stroke="rgb(var(--gold-dark))" strokeWidth="2" />}
    </svg>
  );
}
