import clsx from 'clsx';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MOTIF_LABEL, type Motif } from '../../chess/motifs';
import { GAME_STATE_ORDER, type ContextFilter } from '../../chess/blunderContext';
import type { DailyPlan } from '../../hooks/useDailyPlan';
import { useQuotaGuard } from '../../hooks/useDailyQuota';
import { useCycleDistribution } from '../../hooks/useCycleDistribution';
import { usePracticeEndgames, useTrainableEndgameScenarios } from '../../hooks/useEndgameScenarios';
import { useFeature } from '../../hooks/useFeature';
import {
  useGameStateInsight,
  useMotifInsight,
  usePhaseBlunderInsight,
  useTimeManagementInsight,
  useTimeTroubleInsight,
} from '../../hooks/useInsights';
import { useOpeningTable } from '../../hooks/useOpeningTable';
import { usePathProgress } from '../../hooks/usePathProgress';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { useRatingProgress } from '../../hooks/useRatingProgress';
import { useBrilliancies } from '../../hooks/useBrilliancies';
import { brillianceMoveText, brillianceSide } from '../../models/brilliance';
import { parseUciMove } from '../../chess/moveUtils';
import { MiniBoard } from '../MiniBoard';
import { BrilliantIcon } from '../icons/BrilliantIcon';
import { BRILLIANT_BADGE, GREAT_BADGE } from '../../review/moveClassStyle';
import { groupByTheme, isNamedTheme } from '../../lib/endgameThemes';
import { wonPct } from '../../lib/openingTable';
import { rankFor, rankId, withRenown } from '../../lib/ranks';
import { PHASE_LABEL, SR_BUCKET_LABEL, type BlunderPhase } from '../../models/blunder';
import { SCENARIO_STATUS_LABEL } from '../../models/endgameScenario';
import type { TrainingFocus } from '../../routes/training/trainingFocus';
import type { MessageKey } from '../../i18n/i18n';
import { useT } from '../../i18n/useT';
import { Skeleton } from '../Skeleton';
import { RankProgressBlock } from './RankProgressBlock';
import { rankNeeds } from '../insights/RankBadge';
import { ClockIcon } from '../icons/ClockIcon';
import { EndgameIcon } from '../icons/EndgameIcon';
import { OpeningIcon } from '../icons/OpeningIcon';
import { PathIcon } from '../icons/PathIcon';
import { TrainIcon } from '../icons/TrainIcon';
import { TrendUpIcon } from '../icons/TrendUpIcon';
import { FactBar } from './FactBar';
import { OpenRow, RowLink } from './OpenRow';

// The charting library loads only when someone asks for the rating chart.
const RatingProgressCard = lazy(() =>
  import('../insights/RatingProgressCard').then((m) => ({ default: m.RatingProgressCard })),
);

type RowId = 'tactics' | 'openings' | 'endgames' | 'winning' | 'time' | 'brilliant' | 'progress';

/** Below these a share says nothing yet, so the row waits. */
const MIN_TAGGED = 10;
const MIN_BLUNDERS = 20;
const MIN_OPENING_GAMES = 10;
const MIN_TIMED_MOVES = 50;
/** Bars shown before "All 15 patterns". */
const TOP_MOTIFS = 4;
const TOP_OPENINGS = 3;

const PHASES: readonly BlunderPhase[] = ['opening', 'middlegame', 'endgame'];

/**
 * "Your game" (2026-12-19, the "Rows" dashboard): six plain rows, each with one
 * short fact about the player. A tap opens the row in place with its bars, one
 * Practice button and a way to see the rest; one row is open at a time and all
 * start closed. A row waits until its numbers mean something. /path and
 * /vault?tab=stats open Progress.
 */
export function YourGame({ plan }: { plan: DailyPlan }) {
  const t = useT();
  const navigate = useNavigate();
  const { guard } = useQuotaGuard();
  const { hash } = useLocation();
  const [open, setOpen] = useState<RowId | null>(hash === '#path' || hash === '#stats' ? 'progress' : null);
  const [allMotifs, setAllMotifs] = useState(false);
  const [showRating, setShowRating] = useState(hash === '#stats');

  const motifs = useMotifInsight();
  const phases = usePhaseBlunderInsight();
  const openings = useOpeningTable();
  const scenarios = useTrainableEndgameScenarios();
  const practice = usePracticeEndgames();
  const states = useGameStateInsight();
  const clock = useTimeTroubleInsight();
  const perMove = useTimeManagementInsight();
  const ladder = useCycleDistribution();
  const path = usePathProgress();
  const totals = useTrainingTotals();
  const pathOn = useFeature('path');
  // Games rated since joining; until there are some, no chart to offer.
  const rating = useRatingProgress();
  const brilliancies = useBrilliancies();

  const pending = motifs.isLoading || openings.isPending || scenarios.isLoading || states.isLoading || clock.isLoading || path.isPending;

  useEffect(() => {
    if (pending || (hash !== '#path' && hash !== '#stats')) return;
    setOpen('progress');
    document.getElementById('progress')?.scrollIntoView();
  }, [pending, hash]);

  const train = (focus: TrainingFocus) => {
    if (guard(focus.kindFilter === 'opening' ? 'openings' : 'positions')) navigate('/training', { state: focus });
  };
  const practise = (contextFilter: ContextFilter) => () => train({ contextFilter });

  const rows: { id: RowId; icon: ReactNode; title: string; fact: ReactNode; detail: ReactNode }[] = [];

  // Tactics: which patterns get them, the ones with a name first.
  const counts = (Object.entries(motifs.data?.counts ?? {}) as Array<[Motif, number]>)
    .filter(([m, n]) => m in MOTIF_LABEL && n > 0)
    .sort((a, b) => b[1] - a[1]);
  // A "defensive mistake" is everything without a clearer name: nothing to practise there.
  const topMotif = counts.find(([m]) => m !== 'defensiveMistake') ?? counts[0];
  if (topMotif && (motifs.data?.tagged ?? 0) >= MIN_TAGGED) {
    const phaseTotal = phases.data?.counts.total ?? 0;
    const bench = phases.data?.benchmark;
    const benchTotal = bench ? bench.opening + bench.middlegame + bench.endgame : 0;
    const motifName = (m: Motif) => t.label('motif', m, MOTIF_LABEL[m]);
    rows.push({
      id: 'tactics',
      icon: <TrainIcon />,
      title: t('yg.tactics'),
      fact: t('yg.tactics.fact', { name: motifName(topMotif[0]), count: topMotif[1] }),
      detail: (
        <>
          <div className="flex flex-col gap-1.5">
            {(allMotifs ? counts : counts.slice(0, TOP_MOTIFS)).map(([m, n]) => (
              <FactBar
                key={m}
                label={motifName(m)}
                value={n}
                pct={(100 * n) / counts[0][1]}
                onClick={() => train({ motifFilter: m })}
                testId={`motif-${m}`}
              />
            ))}
          </div>
          {allMotifs && phaseTotal >= MIN_BLUNDERS && phases.data && (
            <div className="flex flex-col gap-1.5" data-testid="phase-bars">
              <h3 className="font-semibold">{t('yg.phase.title')}</h3>
              {PHASES.map((p) => (
                <FactBar
                  key={p}
                  label={t.label('phase', p, PHASE_LABEL[p])}
                  value={`${Math.round((100 * phases.data.counts[p]) / phaseTotal)}%`}
                  pct={(100 * phases.data.counts[p]) / phaseTotal}
                  tick={bench && benchTotal > 0 ? (100 * bench[p]) / benchTotal : null}
                  onClick={phases.data.counts[p] > 0 ? () => train({ phaseFilter: p }) : undefined}
                />
              ))}
              {benchTotal > 0 && <p className="text-sm">{t('yg.phase.tick', { band: phases.data.band })}</p>}
            </div>
          )}
          <Practise onClick={() => train({ motifFilter: topMotif[0] })}>{t('yg.tactics.go')}</Practise>
          {counts.length > TOP_MOTIFS && (
            <RowLink onClick={() => setAllMotifs((v) => !v)} expanded={allMotifs} testId="tactics-all">
              {allMotifs ? t('yg.fewer') : t('yg.tactics.all', { count: counts.length })}
            </RowLink>
          )}
        </>
      ),
    });
  }

  // Openings: the /openings numbers, most played first.
  const played = [...(openings.table?.rows ?? [])].sort((a, b) => b.games - a.games);
  if (played.length > 0 && played.reduce((n, r) => n + r.games, 0) >= MIN_OPENING_GAMES) {
    const won = (r: (typeof played)[number]) => wonPct(r) ?? 0;
    rows.push({
      id: 'openings',
      icon: <OpeningIcon />,
      title: t('nav.openings'),
      fact: t('yg.openings.fact', { name: played[0].family, pct: String(won(played[0])) }),
      detail: (
        <>
          <div className="flex flex-col gap-1.5">
            {played.slice(0, TOP_OPENINGS).map((r) => (
              <FactBar
                key={r.key}
                label={t(r.color === 'white' ? 'yg.openings.asWhite' : 'yg.openings.asBlack', { name: r.family })}
                value={t('openings.won', { pct: String(won(r)) })}
                pct={won(r)}
                onClick={() => navigate(`/openings?opening=${encodeURIComponent(r.key)}`)}
              />
            ))}
          </div>
          {!plan.openingsIdle && (
            <Practise
              onClick={() => train({ kindFilter: 'opening', returnTo: '/openings', ...(plan.openingsDue > 0 ? {} : { practiceAhead: true }) })}
            >
              {t('yg.openings.go')}
            </Practise>
          )}
          <RowLink onClick={() => navigate('/openings')}>{t('yg.openings.all', { count: played.length })}</RowLink>
        </>
      ),
    });
  }

  // Endgames: points that got away and can be won back.
  const own = scenarios.data ?? [];
  if (own.length > 0) {
    const wins = own.filter((s) => s.deservedResult === 'win');
    const draws = own.filter((s) => s.deservedResult === 'draw');
    const openOf = (list: typeof own) => list.filter((s) => s.status !== 'passed').length;
    const rescued = own.length - openOf(own);
    const endings = groupByTheme(own, practice.data ?? []).filter((e) => e.own.length > 0);
    const ending = endings.find((e) => isNamedTheme(e.theme)) ?? endings[0];
    rows.push({
      id: 'endgames',
      icon: <EndgameIcon />,
      title: t('nav.endgames'),
      fact:
        openOf(wins) > 0
          ? t('yg.endgames.wins', { count: openOf(wins) })
          : openOf(draws) > 0
            ? t('yg.endgames.draws', { count: openOf(draws) })
            : t('yg.endgames.clear'),
      detail: (
        <>
          <div className="flex flex-col gap-1.5">
            {wins.length > 0 && <FactBar label={t('yg.endgames.missedWins')} value={wins.length} pct={(100 * wins.length) / own.length} />}
            {draws.length > 0 && <FactBar label={t('yg.endgames.missedDraws')} value={draws.length} pct={(100 * draws.length) / own.length} />}
            <FactBar
              label={t.label('scenarioStatus', 'passed', SCENARIO_STATUS_LABEL.passed)}
              value={t('plan.countOf', { done: rescued, goal: own.length })}
              pct={(100 * rescued) / own.length}
            />
          </div>
          <Practise onClick={() => navigate(ending ? `/endgames?theme=${ending.theme}` : '/endgames')}>{t('yg.endgames.go')}</Practise>
          <RowLink onClick={() => navigate('/endgames')}>{t('yg.endgames.all')}</RowLink>
        </>
      ),
    });
  }

  // Winning positions: how the game stood when the blunder came.
  const st = states.data;
  if (st && st.total >= MIN_BLUNDERS) {
    const slipped = st.byBucket.missedWin.count;
    rows.push({
      id: 'winning',
      icon: <TrendUpIcon />,
      title: t('yg.winning'),
      fact: slipped > 0 ? t('yg.winning.fact', { count: slipped }) : t('yg.winning.none'),
      detail: (
        <>
          <p className="font-semibold">{t('yg.winning.lead')}</p>
          <div className="flex flex-col gap-1.5">
            {GAME_STATE_ORDER.map((b) => {
              const n = st.byBucket[b].count;
              return (
                <FactBar
                  key={b}
                  label={t(`yg.state.${b}` as MessageKey)}
                  value={n}
                  pct={(100 * n) / st.total}
                  onClick={n > 0 ? practise(b) : undefined}
                  testId={`state-${b}`}
                />
              );
            })}
          </div>
          {slipped > 0 && <Practise onClick={practise('missedWin')}>{t('yg.winning.go')}</Practise>}
          <RowLink onClick={() => navigate('/vault?tab=blunders')}>{t('yg.winning.all')}</RowLink>
        </>
      ),
    });
  }

  // Time trouble: blunders under 10% of the clock, and the pace by phase.
  const tt = clock.data;
  if (tt && tt.total >= MIN_BLUNDERS) {
    const low = tt.inTimeTrouble;
    const pace = perMove.data?.samples ?? [];
    const timed = pace.reduce((n, s) => n + s.plyCount, 0) >= MIN_TIMED_MOVES;
    rows.push({
      id: 'time',
      icon: <ClockIcon />,
      title: t('yg.time'),
      fact: low > 0 ? t('yg.time.fact', { count: low }) : t('yg.time.none'),
      detail: (
        <>
          {low > 0 && (
            <div className="flex flex-col gap-1.5">
              {[...PHASES].reverse().map((p) => (
                <FactBar key={p} label={t(`yg.inPhase.${p}` as MessageKey)} value={tt.byPhase[p]} pct={(100 * tt.byPhase[p]) / low} />
              ))}
            </div>
          )}
          {timed && (
            <div className="flex flex-col gap-1" data-testid="pace">
              <h3 className="font-semibold">{t('yg.pace.title')}</h3>
              <dl className="grid grid-cols-3 gap-2">
                {PHASES.map((p) => {
                  const s = pace.find((x) => x.phase === p);
                  return (
                    <div key={p} className="min-w-0">
                      <dt className="truncate text-sm">{t.label('phase', p, PHASE_LABEL[p])}</dt>
                      <dd className="font-mono text-sm font-bold tabular-nums">
                        {s && s.plyCount > 0 ? t('yg.pace.seconds', { count: Math.round(s.averageSeconds) }) : t('plan.noneYet')}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          )}
          {low > 0 && <Practise onClick={practise('timeTrouble')}>{t('yg.time.go', { count: low })}</Practise>}
          {timed && <RowLink onClick={practise('longThink')}>{t('yg.time.long')}</RowLink>}
        </>
      ),
    });
  }

  // Brilliant moves (2026-12-30): only once there is one; never holds the rows back while it loads.
  const moves = brilliancies.data ?? [];
  if (moves.length > 0) {
    const brilliantCount = moves.filter((b) => b.cls === 'brilliant').length;
    const greatCount = moves.length - brilliantCount;
    // Newest first (brilliancies.list): the latest Brilliant, else the latest Great.
    const latest = moves.find((b) => b.cls === 'brilliant') ?? moves[0];
    const mv = parseUciMove(latest.playedUci);
    rows.push({
      id: 'brilliant',
      icon: <BrilliantIcon />,
      title: t('yg.brilliant'),
      fact: [
        brilliantCount > 0 && t('yg.brilliant.count', { count: brilliantCount }),
        greatCount > 0 && t('yg.brilliant.great', { count: greatCount }),
      ]
        .filter(Boolean)
        .join(' · '),
      detail: (
        <>
          <div className="flex items-center gap-3" data-testid="brilliant-latest">
            <MiniBoard
              fen={latest.fen}
              orientation={brillianceSide(latest)}
              arrow={mv ? { from: mv.from, to: mv.to, brush: latest.cls === 'brilliant' ? 'brilliant' : 'great' } : null}
              className="w-28 shrink-0 border-2 border-text-primary"
            />
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-semibold">{t('yg.brilliant.latest')}</span>
              <span className="flex items-center gap-2">
                <span className={clsx('border-2 border-text-primary px-1.5 py-0.5 font-mono text-xs', latest.cls === 'brilliant' ? BRILLIANT_BADGE : GREAT_BADGE)}>
                  {latest.cls === 'brilliant' ? t('vault.brilliant.brilliant') : t('vault.brilliant.great')}
                </span>
                <span className="truncate font-mono text-sm font-bold">{brillianceMoveText(latest)}</span>
              </span>
            </div>
          </div>
          <button type="button" className="btn-primary w-full" onClick={() => navigate(`/review/${latest.gameId}?ply=${latest.ply}`)} data-testid="brilliant-review">
            {t('vault.brilliant.review')}
          </button>
          <RowLink onClick={() => navigate('/vault?tab=brilliant')} testId="brilliant-all">
            {t('yg.brilliant.all', { count: moves.length })}
          </RowLink>
        </>
      ),
    });
  }

  // Progress: the next reward, the ladder, then the rating chart on demand.
  const sr = ladder.data;
  const rank = rankFor(totals.data ?? { positions: 0, activeDays: 0 });
  const srLabel = (b: keyof typeof SR_BUCKET_LABEL) => t.label('srBucket', b, SR_BUCKET_LABEL[b]);
  const learning = sr ? sr.learningByCycle.reduce((n, c) => n + c.count, 0) : 0;
  rows.push({
    id: 'progress',
    icon: <PathIcon />,
    title: t('yg.progress'),
    // The knight card at the top says the rank (B2, 2027-01-01), so the row
    // names what's in the vault; the rank line stays for an empty vault.
    fact:
      sr && sr.total > 0
        ? t('yg.progress.positions', { count: sr.total })
        : [
            withRenown(t.label('rank', rankId(rank.current), rank.current.name), rank.renown),
            rank.next &&
              (rank.positionsToNext > 0
                ? t('rank.toNext', { count: rank.positionsToNext, name: t.label('rank', rankId(rank.next), rank.next.name) })
                : rankNeeds(t, rank)),
          ]
            .filter(Boolean)
            .join(' · '),
    detail: (
      <>
        <RankProgressBlock rank={rank} path={path} pathOn={pathOn} startOpen={hash === '#path'} />
        {sr && sr.total > 0 && (
          <div className="flex flex-col gap-1.5" data-testid="ladder-bars">
            <h3 className="font-semibold">{t('yg.progress.positions', { count: sr.total })}</h3>
            <FactBar label={srLabel('new')} value={sr.newCount} pct={(100 * sr.newCount) / sr.total} />
            <FactBar label={srLabel('learning')} value={learning} pct={(100 * learning) / sr.total} />
            {sr.tryAgain > 0 && <FactBar label={srLabel('tryAgain')} value={sr.tryAgain} pct={(100 * sr.tryAgain) / sr.total} />}
            <FactBar label={srLabel('mastered')} value={sr.mastered} pct={(100 * sr.mastered) / sr.total} />
          </div>
        )}
        {showRating && rating.progress.length > 0 && (
          <Suspense fallback={<Skeleton className="h-44 w-full" />}>
            <RatingProgressCard />
          </Suspense>
        )}
        <span className="flex flex-wrap gap-x-5">
          <RowLink onClick={() => navigate('/achievements')}>{t('yg.progress.achievements')}</RowLink>
          {rating.progress.length > 0 && (
            <RowLink onClick={() => setShowRating((v) => !v)} expanded={showRating} testId="rating-toggle">
              {showRating ? t('yg.progress.ratingHide') : t('yg.progress.rating')}
            </RowLink>
          )}
        </span>
      </>
    ),
  });

  return (
    <section className="flex flex-col gap-2" data-testid="your-game">
      <h2 className="heading-md">{t('yg.title')}</h2>
      <ul className="panel panel-rows">
        {pending
          ? Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex min-h-[4.25rem] items-center gap-3 px-4" aria-hidden>
                <Skeleton className="h-6 w-6 shrink-0" />
                <Skeleton className="h-8 w-44" />
              </li>
            ))
          : rows.map((r) => (
              <OpenRow
                key={r.id}
                id={r.id}
                icon={r.icon}
                title={r.title}
                fact={r.fact}
                open={open === r.id}
                onToggle={() => setOpen((o) => (o === r.id ? null : r.id))}
              >
                {r.detail}
              </OpenRow>
            ))}
      </ul>
    </section>
  );
}

function Practise({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="btn-primary w-full" onClick={onClick} data-testid="row-practice">
      {children}
    </button>
  );
}
