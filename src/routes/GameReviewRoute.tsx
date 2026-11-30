import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chess } from 'chess.js';
import clsx from 'clsx';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { getGame } from '../services/db/games';
import { getBlundersForGames } from '../services/db/blunders';
import { getReview, saveReview, type ReviewAnswer } from '../services/db/reviews';
import { buildReviewPlies, judgeAlternative } from '../review/buildReview';
import {
  classifyReviewMove,
  evalSeries,
  gameAccuracy,
  pickKeyMoves,
  plyLoss,
  REVIEW_CLASSES,
  REVIEW_CLASS_LABEL,
  scoreAnswer,
  type KeyMove,
  type ReviewClass,
  type ReviewPly,
} from '../review/reviewLogic';
import { BoardPanel, type BoardMove } from '../components/BoardPanel';
import { BackLink } from '../components/BackLink';
import { ProgressBar } from '../components/ProgressBar';
import { CheckIcon } from '../components/icons/CheckIcon';
import { playSound } from '../lib/sounds';

type Stage = 'preparing' | 'question' | 'better' | 'reveal' | 'summary';

const CLASS_COLOR: Record<ReviewClass, string> = {
  brilliant: 'bg-inaccuracy text-white',
  good: 'bg-correct text-white',
  inaccuracy: 'bg-surface-3 text-text-primary',
  mistake: 'bg-mistake text-white',
  blunder: 'bg-incorrect text-white',
};

function uciShape(uci: string | null | undefined, brush: string): DrawShape[] {
  if (!uci) return [];
  return [{ orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush }];
}

function moveLabel(p: ReviewPly): string {
  const n = Math.floor(p.index / 2) + 1;
  return p.mover === 'white' ? `${n}. ${p.san}` : `${n}… ${p.san}`;
}

/**
 * /review/:gameId — the question-led review. Before any engine line, you
 * judge five key moves ("Brilliant or blunder?"); for your own mistakes you
 * also find a better move. Then the verdicts, and the full review: eval
 * graph, accuracy, every move classified, and drilling the game's mistakes.
 */
export function GameReviewRoute() {
  const { gameId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const gameQuery = useQuery({ queryKey: ['games', 'one', gameId], queryFn: () => getGame(gameId), enabled: !!gameId });
  const savedQuery = useQuery({ queryKey: ['reviews', gameId], queryFn: () => getReview(gameId), enabled: !!gameId });
  const game = gameQuery.data;
  const userColor: 'white' | 'black' = game?.userColor ?? 'white';

  const [plies, setPlies] = useState<ReviewPly[] | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('preparing');
  const [qi, setQi] = useState(0);
  const [answers, setAnswers] = useState<ReviewAnswer[]>([]);
  const [judging, setJudging] = useState(false);
  const [betterFen, setBetterFen] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const savedOnce = useRef(false);

  useEffect(() => {
    if (!game?.pgn) return;
    const signal = { cancelled: false };
    buildReviewPlies(game.pgn, (done, total) => setProgress({ done, total }), signal)
      .then((p) => {
        setPlies(p);
        // A game reviewed before opens on its summary.
        setStage(savedQuery.data ? 'summary' : 'question');
      })
      .catch((err) => {
        if (!signal.cancelled) setError(err instanceof Error ? err.message : 'Analysis failed');
      });
    return () => {
      signal.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.pgn]);

  const keys: KeyMove[] = useMemo(() => (plies ? pickKeyMoves(plies, userColor) : []), [plies, userColor]);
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
    enabled: stage === 'summary',
  });

  const pickAnswer = (c: ReviewClass) => {
    if (!key) return;
    const correct = c === key.verdict;
    playSound(correct ? 'correct' : scoreAnswer(c, key.verdict) === 1 ? 'move' : 'incorrect');
    setAnswers((a) => [...a.filter((x) => x.ply !== key.ply.index), { ply: key.ply.index, answer: c, verdict: key.verdict, better: null }]);
    setStage(key.askBetter ? 'better' : 'reveal');
    setBetterFen(null);
  };

  const onBetterMove = async (mv: BoardMove) => {
    if (!key || judging) return;
    const chess = new Chess(key.ply.fenBefore);
    let uci: string;
    try {
      const m = chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? 'q' });
      uci = m.from + m.to + (m.promotion ?? '');
    } catch {
      return;
    }
    setBetterFen(chess.fen());
    setJudging(true);
    try {
      const { ok } = await judgeAlternative(chess.fen(), key.ply.evalBefore);
      playSound(ok ? 'correct' : 'incorrect');
      setAnswers((a) => a.map((x) => (x.ply === key.ply.index ? { ...x, better: { uci, ok } } : x)));
    } finally {
      setJudging(false);
      setStage('reveal');
    }
  };

  const next = () => {
    if (qi + 1 < keys.length) {
      setQi(qi + 1);
      setStage('question');
    } else {
      setStage('summary');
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

  if (stage === 'summary') {
    const series = evalSeries(plies);
    const whiteAcc = gameAccuracy(plies, 'white');
    const blackAcc = gameAccuracy(plies, 'black');
    const shown = cursor != null ? plies[cursor] : null;
    const myMistakes = (mistakesQuery.data ?? []).filter((b) => b.kind !== 'opening');
    return (
      <ReviewShell>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" data-testid="review-summary">
          <div className="flex flex-col gap-3">
            <BoardPanel
              fen={shown ? shown.fenAfter : plies[plies.length - 1]?.fenAfter ?? new Chess().fen()}
              orientation={userColor}
              movableFor={null}
              lastMove={shown ? [shown.uci.slice(0, 2), shown.uci.slice(2, 4)] : null}
              shapes={shown && plyLoss(shown) >= 10 ? uciShape(shown.bestMove, 'green') : []}
              viewOnly
            />
            <EvalGraph series={series} cursor={cursor} onPick={setCursor} />
          </div>
          <aside className="flex flex-col gap-4">
            <section className="card flex flex-col gap-2">
              <span className="label">Your reads</span>
              <span className="heading-lg" data-testid="review-score">
                You read {exact} of {keys.length} moves right
              </span>
              <span className="font-mono text-sm">
                {savedQuery.data?.score ?? score}/{savedQuery.data?.max_score ?? maxScore} points
              </span>
            </section>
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
            <section className="card flex flex-col gap-2">
              <span className="label">Every move</span>
              <ol className="flex max-h-64 flex-wrap gap-1 overflow-y-auto" data-testid="review-moves">
                {plies.map((p, i) => {
                  const c = p.book ? null : classifyReviewMove(p);
                  return (
                    <li key={p.index}>
                      <button
                        type="button"
                        onClick={() => setCursor(i)}
                        className={clsx(
                          'border px-1.5 py-0.5 font-mono text-xs',
                          cursor === i ? 'border-text-primary border-2' : 'border-text-primary/20',
                          c && c !== 'good' ? CLASS_COLOR[c] : '',
                        )}
                        title={c ? REVIEW_CLASS_LABEL[c] : 'Book'}
                      >
                        {moveLabel(p)}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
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
                navigate('/moments', { state: { pgn: game.pgn, from: Math.max(0, (cursor ?? 0) - 4), to: (cursor ?? 0) + 4, orientation: userColor } })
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
  const theirs = p.mover !== userColor;
  const revealed = stage === 'reveal';
  const shapes: DrawShape[] =
    stage === 'question'
      ? uciShape(p.uci, 'blue')
      : stage === 'better'
        ? []
        : [...uciShape(p.uci, key.verdict === 'good' || key.verdict === 'brilliant' ? 'green' : 'red'), ...(p.bestMove && p.bestMove !== p.uci ? uciShape(p.bestMove, 'green') : [])];
  return (
    <ReviewShell>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" data-testid="review-question">
        <BoardPanel
          fen={stage === 'better' ? (betterFen ?? p.fenBefore) : stage === 'reveal' ? p.fenBefore : p.fenAfter}
          orientation={userColor}
          movableFor={stage === 'better' && !judging ? p.mover : null}
          lastMove={stage === 'question' ? [p.uci.slice(0, 2), p.uci.slice(2, 4)] : null}
          shapes={shapes}
          onMove={stage === 'better' ? (mv) => void onBetterMove(mv) : undefined}
        />
        <aside className="flex flex-col gap-4">
          <div className="flex gap-1.5" aria-label={`Question ${qi + 1} of ${keys.length}`}>
            {keys.map((k, i) => (
              <span key={k.ply.index} className={clsx('h-2 flex-1 border border-text-primary', i < qi ? 'bg-gold-dark' : i === qi ? 'bg-gold-light' : 'bg-surface-3')} />
            ))}
          </div>
          <section className="card flex flex-col gap-3">
            <span className="label">
              {theirs ? 'Your opponent played' : 'You played'} {moveLabel(p)}
            </span>
            {stage === 'question' && (
              <>
                <h1 className="heading-lg" data-testid="review-prompt">
                  Brilliant or blunder?
                </h1>
                <div className="grid grid-cols-1 gap-2" role="group">
                  {REVIEW_CLASSES.map((c) => (
                    <button key={c} type="button" className="btn-outline justify-start" onClick={() => pickAnswer(c)} data-testid={`answer-${c}`}>
                      {REVIEW_CLASS_LABEL[c]}
                    </button>
                  ))}
                </div>
              </>
            )}
            {stage === 'better' && (
              <>
                <h1 className="heading-lg" data-testid="review-better">
                  What would you play instead?
                </h1>
                <p className="text-sm">Play it on the board.</p>
                {judging && <span className="font-mono text-xs">Checking…</span>}
                <button type="button" className="btn-outline" onClick={() => setStage('reveal')} disabled={judging}>
                  Skip
                </button>
              </>
            )}
            {revealed && answer && (
              <div className="flex flex-col gap-3" data-testid="review-reveal">
                <div className="flex items-center gap-2">
                  <span className={clsx('px-2 py-1 font-mono text-sm', CLASS_COLOR[key.verdict])} data-testid="review-verdict">
                    {REVIEW_CLASS_LABEL[key.verdict]}
                  </span>
                  {answer.answer === key.verdict ? (
                    <span className="inline-flex items-center gap-1 text-correct">
                      <CheckIcon className="h-4 w-4" /> You called it
                    </span>
                  ) : (
                    <span>You said {REVIEW_CLASS_LABEL[answer.answer]}</span>
                  )}
                </div>
                <p className="text-sm text-text-primary">
                  {plyLoss(p) >= 10
                    ? `It gave up ${Math.round(plyLoss(p))}% winning chances.`
                    : key.verdict === 'brilliant'
                      ? 'A real sacrifice, and the engine agrees.'
                      : 'It kept the position.'}
                  {p.bestMove && p.bestMove !== p.uci && plyLoss(p) >= 5 && (
                    <> The engine's move: <span className="font-mono">{new Chess(p.fenBefore).move({ from: p.bestMove.slice(0, 2), to: p.bestMove.slice(2, 4), promotion: p.bestMove[4] })?.san}</span>.</>
                  )}
                </p>
                {answer.better && (
                  <p className="text-sm" data-testid="review-better-result">
                    Your move {answer.better.ok ? 'holds: within 5% of the best.' : "doesn't hold it either."}
                  </p>
                )}
                <button type="button" className="btn-primary" onClick={next} data-testid="review-next">
                  {qi + 1 < keys.length ? 'Next move' : 'See the full review'}
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </ReviewShell>
  );
}

function ReviewShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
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
