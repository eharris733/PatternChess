import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuotaGuard } from '../hooks/useDailyQuota';
import { DailyLimitCountdown } from '../components/supporter/DailyLimitCountdown';
import { LockIcon } from '../components/icons/LockIcon';
import { playersHeading } from '../components/openings/TheoryMovesLine';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import type { DrawShape } from 'chessground/draw';
import { Skeleton, SkeletonLabel } from '../components/Skeleton';
import { BoardPanel } from '../components/BoardPanel';
import { MasteryDots } from '../components/MasteryDots';
import { DeviationCard, moveLabel } from '../components/openings/DeviationCard';
import {
  costlyExitGames,
  headlineOpening,
  trainableLeaks,
  typicalExitMove,
  type DeviationLeak,
  type OpeningSummary,
} from '../chess/openingDeviation';
import { CASTLING_NORMALIZE, isUciMove, parseUciMove, toKey } from '../chess/moveUtils';
import { formatOpeningDisplay } from '../chess/openingNames';
import { useOpeningDeviations } from '../hooks/useOpeningDeviations';
import { isDue, useDrillsOfKind } from '../hooks/useDrillsOfKind';
import { useRepertoire } from '../hooks/useRepertoire';
import { useAuth } from '../auth/useAuth';
import { recordOpeningReview } from '../lib/openingReviews';
import { studiesForOpening } from '../learn/catalog';
import { useFeature } from '../hooks/useFeature';
import { srBucket, type Blunder } from '../models/blunder';
import { repertoireMoveFor, type RepertoireMap } from '../models/repertoire';
import { startOpeningDeviationScan } from '../services/openingDeviationService';
import { scanItemsLeft, useOpeningScanStore } from '../state/openingScanStore';
import { useLibraryProgress, type LibraryProgress } from '../hooks/useLibraryProgress';
import { OpeningsBuildingPanel } from '../components/openings/OpeningsBuildingPanel';
import { useT } from '../i18n/useT';
import { useContentReady } from '../hooks/useContentReady';
import { UpdatingLine } from '../components/UpdatingLine';
import type { MessageKey } from '../i18n/i18n';

type ColorTab = 'all' | 'white' | 'black';

const COLOR_TABS: Array<[ColorTab, MessageKey]> = [
  ['all', 'openings.tab.all'],
  ['white', 'openings.tab.white'],
  ['black', 'openings.tab.black'],
];

const LEAKS_SHOWN = 5;

function familyName(s: OpeningSummary): string {
  return formatOpeningDisplay({ name: s.family, eco: null }) ?? s.family;
}


/** Small square in the side's colour — the chess way to say "as White/Black". */
function SideSwatch({ color }: { color: 'white' | 'black' }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'inline-block h-3.5 w-3.5 shrink-0 border-2 border-text-primary',
        color === 'white' ? 'bg-[#ffffff]' : 'bg-[#1a1a1a]',
      )}
    />
  );
}

/** Arrow for a UCI move; none for a malformed one (it would draw at NaN). */
function arrow(uci: string, brush: string): DrawShape[] {
  if (!isUciMove(uci)) return [];
  const m = parseUciMove(uci);
  return [{ orig: toKey(m.from), dest: toKey(m.to), brush }];
}

/** Drill rows for the summary's leaks that are still live (not retired). */
function drillsFor(leaks: DeviationLeak[], drills: Map<string, Blunder> | undefined): Blunder[] {
  if (!drills) return [];
  const out: Blunder[] = [];
  const seen = new Set<string>();
  for (const l of leaks) {
    const d = l.blunderId ? drills.get(l.blunderId) : undefined;
    if (d && !seen.has(d.id)) {
      seen.add(d.id);
      out.push(d);
    }
  }
  return out;
}

/** The user's saved move at this leak's position, when it differs from what they played. */
function repertoireNote(leak: DeviationLeak, color: 'white' | 'black', rep: RepertoireMap | undefined) {
  const saved = repertoireMoveFor(rep, color, leak.fenBefore);
  if (!saved) return null;
  const norm = (u: string) => CASTLING_NORMALIZE[u] ?? u;
  return norm(saved.uci) === norm(leak.playedUci) ? null : saved;
}

/** "Your biggest opening leak": the aha moment, with one button to start fixing it. */
function OpeningsHero({
  summary,
  drills,
  drillsPending,
  onDrill,
}: {
  summary: OpeningSummary;
  drills: Blunder[];
  /** The drill list is still loading: hold the button's place so nothing jumps. */
  drillsPending: boolean;
  onDrill: () => void;
}) {
  const t = useT();
  const costly = trainableLeaks(summary).filter((l) => l.avgChancesLost != null);
  const top = [...costly].sort((a, b) => b.count - a.count || b.score - a.score)[0];
  const games = costlyExitGames(summary);
  const exitMove = typicalExitMove(summary);
  const shapes = useMemo(
    () =>
      top
        ? [...top.theoryMoves.slice(0, 2).flatMap((t) => arrow(t.uci, 'green')), ...arrow(top.playedUci, 'red')]
        : [],
    [top],
  );
  if (!top) return null;
  const main = top.theoryMoves[0];

  return (
    <section className="card flex flex-col sm:flex-row gap-5" data-testid="openings-hero">
      <div className="w-full sm:w-56 shrink-0">
        <BoardPanel
          fen={top.fenBefore}
          orientation={summary.color}
          movableFor={null}
          shapes={shapes}
          viewOnly
          coordinates={false}
          sounds={false}
        />
      </div>
      <div className="flex flex-col gap-3 min-w-0">
        <span className="label">{t('openings.hero.label')}</span>
        <h2 className="heading-lg">
          {t(exitMove != null ? 'openings.hero.titleBy' : 'openings.hero.title', {
            family: familyName(summary),
            color: summary.color === 'white' ? t('openings.hero.white') : t('openings.hero.black'),
            move: exitMove ?? '',
            count: games,
          })}
        </h2>
        <p className="text-text-primary">
          {t.rich(top.count > 1 ? 'openings.hero.mostRepeatedN' : 'openings.hero.mostRepeated', {
            move: (
              <span className="font-mono font-semibold text-incorrect">
                {moveLabel(top.fenBefore, top.moveNumber, top.playedSan)}
              </span>
            ),
            count: top.count,
          })}
          {main && (
            <>
              {' '}
              {playersHeading(main.tier, t)}{' '}
              <span className="font-mono font-semibold text-correct">{main.san}</span>
              {main.games > 0 ? ` ${t('openings.hero.pctOfTime', { pct: Math.round(main.share) })}` : ''}.
            </>
          )}
        </p>
        {drillsPending ? (
          <Skeleton className="h-11 w-48 mt-auto" />
        ) : (
          drills.length > 0 && (
            <button
              type="button"
              className="btn-primary self-start mt-auto"
              onClick={onDrill}
              data-testid="hero-drill"
            >
              {drills.length === 1 ? t('openings.hero.drillOne') : t('openings.hero.drillMany', { count: drills.length })}
            </button>
          )
        )}
      </div>
    </section>
  );
}

/** The hero's shape (board + sentence + button) while the report loads, so it never pushes the list down. */
function OpeningsHeroSkeleton() {
  const t = useT();
  return (
    <section className="card flex flex-col gap-3" aria-busy="true" data-testid="openings-hero-skeleton">
      <SkeletonLabel>{t('skel.openings')}</SkeletonLabel>
      <div className="flex flex-col sm:flex-row gap-5">
      <div className="w-full sm:w-56 shrink-0">
        <Skeleton className="aspect-square w-full" />
      </div>
      <div className="flex flex-1 flex-col gap-3 min-w-0">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-7 w-full" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-11 w-48 mt-auto" />
      </div>
      </div>
    </section>
  );
}

/**
 * Background-progress notes float over the page's corner instead of sitting
 * in the flow: they come and go while the scan runs, and an in-flow line
 * pushed the whole report down (and back up) each time.
 */
function StatusToast({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-30 flex justify-end sm:left-auto sm:max-w-md">
      {children}
    </div>
  );
}

function OpeningPatternCard({
  summary,
  expanded,
  onToggle,
  drillMap,
  repertoire,
  onDrill,
}: {
  summary: OpeningSummary;
  expanded: boolean;
  onToggle: () => void;
  drillMap: Map<string, Blunder> | undefined;
  repertoire: RepertoireMap | undefined;
  onDrill: (ids: string[], label: string) => void;
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const trainable = trainableLeaks(summary);
  const leaks = showAll ? summary.leaks : trainable;
  const drills = drillsFor(trainable, drillMap);
  const mastered = drills.filter((d) => srBucket(d) === 'mastered').length;
  const due = drills.filter((d) => isDue(d)).length;
  const costlyGames = costlyExitGames(summary);
  const exitMove = typicalExitMove(summary);
  const learnOn = useFeature('learn');
  const studies = learnOn ? studiesForOpening(summary.family, summary.color) : [];
  const name = familyName(summary);
  const hiddenSound = summary.leaks.length - trainable.length;

  return (
    <section className="card !p-0" data-testid="opening-section">
      <div className="flex items-center gap-3 p-4 sm:p-5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex-1 min-w-0 text-left flex flex-col gap-1 hover:opacity-80 transition-opacity"
        >
          <span className="flex items-center gap-2">
            <SideSwatch color={summary.color} />
            <h2 className="heading-md truncate">{name}</h2>
          </span>
          <span className="text-text-primary text-sm">
            {costlyGames > 0
              ? `${t('openings.card.leftTheory', { costly: costlyGames, count: summary.games })}${
                  exitMove != null ? t('openings.card.usuallyBy', { move: exitMove }) : ''
                }`
              : summary.pendingEvals > 0
                ? t('openings.card.checking', { count: summary.games })
                : t('openings.card.noCostly', { count: summary.games })}
          </span>
          {drills.length > 0 && (
            <span className="flex items-center gap-2 text-sm text-text-primary" data-testid="opening-mastery">
              <MasteryDots
                cycleNumber={Math.round(drills.reduce((n, d) => n + Math.min(d.cycleNumber, 4), 0) / drills.length)}
                size="sm"
              />
              <span className="font-semibold">
                {t('openings.card.mastered', { mastered, total: drills.length })}
              </span>
              {due > 0 && <span className="font-semibold text-gold-dark">{t('openings.card.due', { count: due })}</span>}
            </span>
          )}
        </button>
        {drills.length > 0 && (
          <button
            type="button"
            className="btn-outline text-sm shrink-0"
            data-testid="drill-opening"
            onClick={() => onDrill(drills.map((d) => d.id), name)}
          >
            {t('openings.card.drill', { count: drills.length })}
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t-2 border-text-primary/20 p-4 sm:p-5 flex flex-col gap-4">
          {leaks.length === 0 ? (
            <p className="text-text-primary text-sm">
              {summary.pendingEvals > 0
                ? t('openings.card.stillChecking')
                : summary.userLeft === 0
                  ? t('openings.card.neverLeft')
                  : t('openings.card.allHeld')}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {leaks.slice(0, LEAKS_SHOWN).map((leak) => (
                <DeviationCard
                  key={leak.key}
                  leak={leak}
                  color={summary.color}
                  openingLabel={name}
                  drill={leak.blunderId ? (drillMap?.get(leak.blunderId) ?? null) : null}
                  repertoireMove={repertoireNote(leak, summary.color, repertoire)}
                />
              ))}
            </ul>
          )}
          {hiddenSound > 0 && (
            <button
              type="button"
              className="self-start text-sm font-semibold text-text-primary underline hover:no-underline"
              onClick={() => setShowAll((v) => !v)}
              data-testid="toggle-all-exits"
            >
              {showAll
                ? t('openings.card.hideHeld')
                : t('openings.card.showHeld', { count: hiddenSound })}
            </button>
          )}

          {studies.length > 0 && (
            <div className="flex flex-col gap-2" data-testid="suggested-studies">
              <span className="label">{t('openings.card.studies')}</span>
              <ul className="flex flex-wrap gap-2">
                {studies.map((s) => (
                  <li key={s.slug}>
                    <Link to={`/learn/${s.slug}`} className="pill">
                      {s.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const REPORT_READY_KEY = 'pc:openings-ready:';

/** Per-user "the first full report has been built" flag (localStorage; best effort). */
function useReportReady(uid: string | null): [boolean, () => void] {
  const read = () => {
    if (!uid) return false;
    try {
      return window.localStorage.getItem(REPORT_READY_KEY + uid) === '1';
    } catch {
      return false;
    }
  };
  const [ready, setReady] = useState(read);
  const [forUid, setForUid] = useState(uid);
  if (forUid !== uid) {
    setForUid(uid);
    setReady(read());
  }
  const markReady = useCallback(() => {
    setReady(true);
    if (!uid) return;
    try {
      window.localStorage.setItem(REPORT_READY_KEY + uid, '1');
    } catch {
      // Storage blocked: the flag lasts for this visit only.
    }
  }, [uid]);
  return [ready, markReady];
}

/**
 * While the first report is still being built, the openings that are ready
 * show right away and this slim line says the rest is on its way.
 */
function CheckingMoreBanner({
  library,
  scan,
}: {
  library: LibraryProgress;
  scan: ReturnType<typeof useOpeningScanStore.getState>;
}) {
  const t = useT();
  const left = scanItemsLeft(scan);
  const detail =
    library.phase === 'importing'
      ? library.importTotal
        ? t('openings.checking.importingOf', { count: library.imported, total: library.importTotal })
        : t('openings.checking.importing', { count: library.imported })
      : library.phase === 'analyzing'
        ? t('openings.checking.analyzing', { done: library.analyzed, total: library.analyzeTotal })
        : scan.bookUnavailable
          ? t('openings.bookDown')
          : left > 0
            ? t('openings.checking.left', { count: left })
            : scan.unanalyzed > 0
              ? t('openings.waiting', { count: scan.unanalyzed })
              : null;
  return (
    <p
      className="flex items-center gap-2 text-text-primary text-sm border-2 border-text-primary bg-surface shadow-card px-3 py-2"
      data-testid="openings-checking"
      aria-live="polite"
    >
      <span
        aria-hidden
        className="inline-block w-3 h-3 shrink-0 border-2 border-gold-dark border-t-transparent rounded-full animate-spin"
      />
      <span>
        <span className="font-semibold">{t('openings.checking.label')}</span>
        {detail ? ` ${detail}` : ''}
      </span>
    </p>
  );
}

/** Once the report exists, new games join it in the background — say so, never block it. */
function ReportUpdatingBanner({
  library,
  scan,
}: {
  library: LibraryProgress;
  scan: ReturnType<typeof useOpeningScanStore.getState>;
}) {
  const t = useT();
  const left = scanItemsLeft(scan);
  let text: string | null = null;
  if (library.phase === 'importing') {
    text = t('openings.updating.importing');
  } else if (library.phase === 'analyzing') {
    text = t('openings.updating.analyzing', { done: library.analyzed, total: library.analyzeTotal });
  } else if ((scan.phase === 'checking' || scan.phase === 'waiting') && (left > 0 || scan.unanalyzed > 0)) {
    text =
      scan.unanalyzed > 0
        ? t('openings.updating.waiting', { count: scan.unanalyzed })
        : t('openings.updating.adding', { count: left });
  }
  if (!text) return null;
  return (
    <p
      className="text-text-primary text-sm border-2 border-text-primary bg-surface shadow-card px-3 py-2"
      data-testid="openings-updating"
      aria-live="polite"
    >
      {text}
    </p>
  );
}

export function OpeningsRoute() {
  const { refreshProfile, user } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const colorParam = params.get('color');
  const color: ColorTab = colorParam === 'white' || colorParam === 'black' ? colorParam : 'all';
  const setColor = (next: ColorTab) => {
    const p = new URLSearchParams(params);
    if (next === 'all') p.delete('color');
    else p.set('color', next);
    setParams(p, { replace: true });
  };

  const scan = useOpeningScanStore();
  const library = useLibraryProgress();
  useEffect(() => startOpeningDeviationScan(), []);
  // A finished pass doesn't see games sync adds later: start another when
  // sync moves on (import → analysis → idle).
  useEffect(() => {
    const phase = useOpeningScanStore.getState().phase;
    if (phase === 'done' || phase === 'stopped') return startOpeningDeviationScan();
  }, [library.phase]);

  // The report stays behind the building panel until it is complete once.
  const [ready, markReady] = useReportReady(user?.id ?? null);
  const syncBusy = library.phase === 'importing' || library.phase === 'analyzing';
  const complete = scan.phase === 'done' && scan.unanalyzed === 0 && !syncBusy;
  useEffect(() => {
    if (complete && !ready) markReady();
  }, [complete, ready, markReady]);

  const [expanded, setExpanded] = useState<string | null>(null);
  const query = useOpeningDeviations();
  const drillsQuery = useDrillsOfKind('opening');
  const repertoire = useRepertoire();

  const summaries = useMemo(
    () => (query.data ?? []).filter((s) => color === 'all' || s.color === color),
    [query.data, color],
  );
  const hero = useMemo(() => headlineOpening(summaries), [summaries]);
  const heroDrills = useMemo(
    () => (hero ? drillsFor(trainableLeaks(hero), drillsQuery.data) : []),
    [hero, drillsQuery.data],
  );
  const firstKey = summaries[0] ? `${summaries[0].family}|${summaries[0].color}` : null;
  const openKey = expanded ?? firstKey;

  const allDrills = useMemo(() => [...(drillsQuery.data?.values() ?? [])], [drillsQuery.data]);
  const dueCount = allDrills.filter((d) => isDue(d)).length;
  const masteredCount = allDrills.filter((d) => srBucket(d) === 'mastered').length;

  const countReview = () => recordOpeningReview(() => void refreshProfile());
  // Free players review openingsPerDay(level) openings a day (dailyLimit.ts).
  const { quota, guard } = useQuotaGuard();
  const openingsLocked = quota.openings.locked;
  const drill = (ids: string[], label: string) => {
    if (!guard('openings')) return;
    countReview();
    navigate('/training', { state: { blunderIds: ids, focusLabel: label } });
  };

  // Until the first full report exists, the building panel shows only while
  // there's nothing to show: the first opening with data replaces it, and
  // a slim banner covers the rest.
  const hasData = (query.data?.length ?? 0) > 0;
  const firstBuild = !ready && !complete && scan.phase !== 'stopped';
  useContentReady('openings', !query.isPending && (hasData || scan.phase !== 'idle'), hasData && query.isFetching);
  // While the report loads, the report's own skeleton shows (below), so the
  // page keeps its shape when the data lands instead of swapping layouts.
  if (!ready && !hasData && !query.isPending) {
    return (
      <div className="max-w-3xl mx-auto flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <span className="label">{t('nav.openings')}</span>
          <h1 className="heading-xl">{t('openings.title')}</h1>
        </header>
        {scan.phase === 'idle' ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <OpeningsBuildingPanel library={library} scan={scan} onShowPartial={markReady} />
        )}
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="label">{t('nav.openings')}</span>
          <h1 className="heading-xl">{t('openings.title')}</h1>
          {drillsQuery.isPending ? (
            <Skeleton className="h-5 w-56" />
          ) : (
            allDrills.length > 0 && (
              <p className="text-text-primary text-sm" data-testid="openings-stats">
                {t('openings.stats', { count: allDrills.length, mastered: masteredCount })}
              </p>
            )
          )}
        </div>
        {drillsQuery.isPending ? (
          <Skeleton className="h-11 w-40" />
        ) : dueCount > 0 && (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              className="btn-primary gap-2"
              data-testid="review-due"
              onClick={() => {
                if (!guard('openings')) return;
                countReview();
                navigate('/training', { state: { kindFilter: 'opening' } });
              }}
            >
              {openingsLocked && <LockIcon className="h-4 w-4" />}
              {t('openings.reviewDue', { count: dueCount })}
            </button>
            {openingsLocked && <DailyLimitCountdown resetsAt={quota.resetsAt} testId="openings-unlocks" />}
          </div>
        )}
      </header>

      <UpdatingLine active={hasData && query.isFetching && !firstBuild} />

      <StatusToast>
        {firstBuild ? (
          <CheckingMoreBanner library={library} scan={scan} />
        ) : (
          <ReportUpdatingBanner library={library} scan={scan} />
        )}
      </StatusToast>

      {query.isPending ? (
        <OpeningsHeroSkeleton />
      ) : (
        hero && (
          <OpeningsHero
            summary={hero}
            drills={heroDrills}
            drillsPending={drillsQuery.isPending}
            onDrill={() => drill(heroDrills.map((d) => d.id), familyName(hero))}
          />
        )
      )}

      <div role="tablist" aria-label={t('openings.tab.aria')} className="flex gap-1.5">
        {COLOR_TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={color === id}
            data-testid={`tab-${id}`}
            onClick={() => setColor(id)}
            className={clsx(
              'px-4 py-2 text-sm font-mono uppercase tracking-tight border-2 rounded-none transition-colors',
              color === id
                ? 'bg-text-primary text-bg border-text-primary'
                : 'bg-surface text-text-primary border-text-primary hover:bg-accent/15',
            )}
          >
            {t(label)}
          </button>
        ))}
      </div>

      {query.isPending ? (
        <div className="flex flex-col gap-3">
          {/* The first card opens expanded: its skeleton is tall to match. */}
          <Skeleton className="h-80 w-full" />
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <p className="text-text-primary text-sm">{t('openings.loadError')}</p>
      ) : summaries.length === 0 ? (
        <div className="card flex flex-col gap-2" data-testid="openings-empty">
          <h2 className="heading-md">{t('openings.empty')}</h2>
          <p className="text-text-primary text-sm">
            {t('openings.emptyHelp')}
          </p>
          <Link to="/dashboard" className="pill self-start">
            {t('openings.goDashboard')}
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {summaries.map((s) => {
            const key = `${s.family}|${s.color}`;
            return (
              <OpeningPatternCard
                key={key}
                summary={s}
                expanded={openKey === key}
                onToggle={() => setExpanded(openKey === key ? '' : key)}
                drillMap={drillsQuery.data}
                repertoire={repertoire.data}
                onDrill={drill}
              />
            );
          })}
        </div>
      )}

      <p className="text-text-primary text-xs" data-testid="book-attribution">
        {t.rich('openings.attribution', {
          broadcast: (
            <a className="underline" href="https://database.lichess.org/#broadcasts" target="_blank" rel="noreferrer">
              {t('openings.attr.broadcast')}
            </a>
          ),
          elite: (
            <a className="underline" href="https://database.nikonoel.fr/" target="_blank" rel="noreferrer">
              {t('openings.attr.elite')}
            </a>
          ),
          evals: (
            <a className="underline" href="https://database.lichess.org/#evals" target="_blank" rel="noreferrer">
              {t('openings.attr.evals')}
            </a>
          ),
        })}
      </p>
    </div>
  );
}
