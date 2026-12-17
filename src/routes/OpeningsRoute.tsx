import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuotaGuard } from '../hooks/useDailyQuota';
import { DailyLimitCountdown } from '../components/supporter/DailyLimitCountdown';
import { LockIcon } from '../components/icons/LockIcon';
import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Skeleton } from '../components/Skeleton';
import { MasteryDots } from '../components/MasteryDots';
import { DeviationCard } from '../components/openings/DeviationCard';
import { OpeningFocusCard, SideSwatch } from '../components/openings/OpeningFocusCard';
import { OpeningsTourCard, useOpeningsTour } from '../components/openings/OpeningsTour';
import {
  costlyExitGames,
  isCostly,
  trainableLeaks,
  typicalExitMove,
  type DeviationLeak,
  type OpeningSummary,
} from '../chess/openingDeviation';
import { formatOpeningDisplay } from '../chess/openingNames';
import { useOpeningDeviations } from '../hooks/useOpeningDeviations';
import { isDue, useDrillsOfKind } from '../hooks/useDrillsOfKind';
import { useOpeningFocus } from '../hooks/useOpeningFocus';
import { useOpeningTable } from '../hooks/useOpeningTable';
import { useAuth } from '../auth/useAuth';
import { recordOpeningReview } from '../lib/openingReviews';
import { studiesForOpening } from '../learn/catalog';
import { useFeature } from '../hooks/useFeature';
import { srBucket, type Blunder } from '../models/blunder';
import { defaultOpeningFocus, openingKey, type OpeningFocusState } from '../lib/openingFocus';
import { openingEloAtStake, openingScore } from '../lib/openingElo';
import { TOP_OPENINGS, type OpeningRow } from '../lib/openingTable';
import { courseForOpening } from '../lib/courses';
import { startOpeningDeviationScan } from '../services/openingDeviationService';
import { scanItemsLeft, useOpeningScanStore } from '../state/openingScanStore';
import { useLibraryProgress, type LibraryProgress } from '../hooks/useLibraryProgress';
import { OpeningsBuildingPanel } from '../components/openings/OpeningsBuildingPanel';
import { useLocaleStore } from '../i18n/localeStore';
import { useT, type Translator } from '../i18n/useT';
import { useContentReady } from '../hooks/useContentReady';
import { UpdatingLine } from '../components/UpdatingLine';
import type { TimeControlCategory } from '../services/chessApiService';

const LEAKS_SHOWN = 5;

function familyName(s: { family: string }): string {
  return formatOpeningDisplay({ name: s.family, eco: null }) ?? s.family;
}

const TC_KEY = {
  bullet: 'gameType.bullet',
  blitz: 'gameType.blitz',
  rapid: 'gameType.rapid',
  classical: 'gameType.classical',
} as const;

/** "rapid", "blitz and rapid": the time controls the cards cover, in words. */
function timeControlWords(tcs: readonly TimeControlCategory[], t: Translator, locale: string): string {
  const order: TimeControlCategory[] = ['bullet', 'blitz', 'rapid', 'classical'];
  const words = order.filter((tc) => tcs.includes(tc)).map((tc) => t(TC_KEY[tc]).toLocaleLowerCase(locale));
  try {
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(words);
  } catch {
    return words.join(', ');
  }
}

/**
 * Games where the player's own exit from this opening's theory cost them,
 * counted over `gameIds` (the games the cards cover) when given.
 */
function costlyExitsIn(s: OpeningSummary | undefined, gameIds: Set<string> | null): number {
  if (!s) return 0;
  if (!gameIds) return costlyExitGames(s);
  let n = 0;
  for (const l of s.leaks) if (isCostly(l.worst)) for (const id of l.gameIds) if (gameIds.has(id)) n++;
  return n;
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
  onDrill,
}: {
  summary: OpeningSummary;
  expanded: boolean;
  onToggle: () => void;
  drillMap: Map<string, Blunder> | undefined;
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
  const locale = useLocaleStore((s) => s.locale);
  const navigate = useNavigate();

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
  const [othersOpen, setOthersOpen] = useState(false);
  const query = useOpeningDeviations();
  const drillsQuery = useDrillsOfKind('opening');
  const { table, isPending: tablePending } = useOpeningTable();
  const focus = useOpeningFocus();

  // The four most-played openings get a card; everything else folds away.
  const top = useMemo(() => (table?.rows ?? []).slice(0, TOP_OPENINGS), [table]);
  const topKeys = useMemo(() => new Set(top.map((r) => r.key)), [top]);
  const summaryByKey = useMemo(
    () => new Map((query.data ?? []).map((s) => [openingKey(s.family, s.color), s] as const)),
    [query.data],
  );
  const others = useMemo(
    () => (query.data ?? []).filter((s) => !topKeys.has(openingKey(s.family, s.color))),
    [query.data, topKeys],
  );
  // Elo at stake counts only openings with a costly theory exit to fix.
  const elo = useMemo(
    () =>
      openingEloAtStake(table?.rows ?? [], (o) => {
        const row = o as OpeningRow;
        return costlyExitsIn(summaryByKey.get(row.key), table?.timeControls ? row.gameIds : null) > 0;
      }),
    [table, summaryByKey],
  );

  // Never chosen: the lowest-scoring of the top four starts as "Working on"
  // (written once, so the plan follows it too).
  const wroteDefault = useRef(false);
  useEffect(() => {
    if (wroteDefault.current || !focus.ready || focus.focus !== null || top.length === 0) return;
    wroteDefault.current = true;
    const first = defaultOpeningFocus(top.map((r) => ({ key: r.key, score: openingScore(r) })));
    if (first) focus.save(first);
  }, [focus, top]);

  const drillsOf = useCallback(
    (key: string) => {
      const s = summaryByKey.get(key);
      return s ? drillsFor(trainableLeaks(s), drillsQuery.data) : [];
    },
    [summaryByKey, drillsQuery.data],
  );

  const countReview = () => recordOpeningReview(() => void refreshProfile());
  // Free players review openingsPerDay(level) openings a day (dailyLimit.ts).
  const { quota, guard } = useQuotaGuard();
  const openingsLocked = quota.openings.locked;
  const drill = (ids: string[], label: string) => {
    if (!guard('openings')) return;
    countReview();
    navigate('/training', { state: { blunderIds: ids, focusLabel: label } });
  };

  const dueCount = useMemo(() => [...(drillsQuery.data?.values() ?? [])].filter((d) => isDue(d)).length, [drillsQuery.data]);
  const knownKeys = useMemo(() => new Set([...topKeys, ...summaryByKey.keys()]), [topKeys, summaryByKey]);
  const working = (focus.focus?.working ?? []).filter((k) => knownKeys.has(k));
  // "Start: <opening>": the first opening being worked on that has exits to drill.
  const startWith = useMemo(() => {
    const order = [...top.map((r) => r.key), ...others.map((s) => openingKey(s.family, s.color))];
    for (const key of order) {
      if (focus.stateOf(key) !== 'working') continue;
      const ids = drillsOf(key).map((d) => d.id);
      if (ids.length === 0) continue;
      const family = top.find((r) => r.key === key)?.family ?? summaryByKey.get(key)?.family ?? key;
      return { key, ids, name: familyName({ family }) };
    }
    return null;
  }, [top, others, focus, drillsOf, summaryByKey]);

  const hasData = (query.data?.length ?? 0) > 0;
  const cardsReady = !tablePending && !query.isPending;
  const tour = useOpeningsTour(user?.id, cardsReady && top.length > 0);
  const tcWords = table?.timeControls ? timeControlWords(table.timeControls, t, locale) : null;
  const tourText = (() => {
    if (tour.step === 0) {
      const four = top.length === TOP_OPENINGS;
      const first = tcWords
        ? four
          ? t('openings.tour.fourIn', { tc: tcWords })
          : t('openings.tour.topIn', { count: top.length, tc: tcWords })
        : four
          ? t('openings.tour.four')
          : t('openings.tour.top', { count: top.length });
      return elo.total >= 1 ? `${first} ${t('openings.tour.elo', { elo: String(elo.total) })}` : first;
    }
    return tour.step === 1 ? t('openings.tour.score') : t('openings.tour.pick');
  })();

  // Until the first full report exists, the building panel shows only while
  // there's nothing to show: the first opening with data replaces it, and
  // a slim banner covers the rest.
  const firstBuild = !ready && !complete && scan.phase !== 'stopped';
  useContentReady('openings', !query.isPending && (hasData || scan.phase !== 'idle'), hasData && query.isFetching);
  // While the report loads, the cards' own skeleton shows (below), so the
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

  const setState = (key: string, next: OpeningFocusState) => focus.setState(key, next);

  const actions =
    startWith || dueCount > 0 ? (
      <div className="flex flex-col items-end gap-1">
        <div className="flex flex-wrap justify-end gap-2">
          {dueCount > 0 && (
            <button
              type="button"
              className="btn-outline gap-2"
              data-testid="review-due"
              onClick={() => {
                if (!guard('openings')) return;
                countReview();
                navigate('/training', { state: { kindFilter: 'opening' } });
              }}
            >
              {openingsLocked && !startWith && <LockIcon className="h-4 w-4" />}
              {t('openings.reviewDue', { count: dueCount })}
            </button>
          )}
          {startWith && (
            <button
              type="button"
              className="btn-primary gap-2"
              onClick={() => drill(startWith.ids, startWith.name)}
              data-testid="openings-start"
            >
              {openingsLocked && <LockIcon className="h-4 w-4" />}
              {t('openings.focus.start', { opening: startWith.name })}
            </button>
          )}
        </div>
        {openingsLocked && <DailyLimitCountdown resetsAt={quota.resetsAt} testId="openings-unlocks" />}
      </div>
    ) : null;


  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="label">{t('nav.openings')}</span>
          <h1 className="heading-xl" data-testid="openings-heading">
            {tcWords ? t('openings.focus.titleIn', { tc: tcWords }) : t('openings.focus.title')}
          </h1>
        </div>
        {cardsReady && top.length > 0 && (
          <span className="text-sm font-semibold text-text-primary" data-testid="openings-working-count">
            {t('openings.focus.workingCount', { count: working.length })}
          </span>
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

      {!cardsReady ? (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true" data-testid="openings-cards-skeleton">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-56 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <p className="text-text-primary text-sm">{t('openings.loadError')}</p>
      ) : top.length === 0 && others.length === 0 ? (
        <div className="card flex flex-col gap-2" data-testid="openings-empty">
          <h2 className="heading-md">{t('openings.empty')}</h2>
          <p className="text-text-primary text-sm">{t('openings.emptyHelp')}</p>
          <Link to="/dashboard" className="pill self-start">
            {t('openings.goDashboard')}
          </Link>
          {actions && <div className="self-end">{actions}</div>}
        </div>
      ) : (
        <>
          {top.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2" data-testid="openings-top">
              {top.map((row: OpeningRow) => {
                const name = familyName(row);
                const drills = drillsOf(row.key);
                const course = courseForOpening(row.family, row.color);
                return (
                  <OpeningFocusCard
                    key={row.key}
                    row={row}
                    name={name}
                    state={focus.stateOf(row.key)}
                    exits={costlyExitsIn(summaryByKey.get(row.key), table?.timeControls ? row.gameIds : null)}
                    elo={elo.perOpening.get(row.key) ?? 0}
                    drills={drills.length}
                    course={course}
                    tour={tour.focus}
                    onState={(next) => setState(row.key, next)}
                    onDrill={() => drill(drills.map((d) => d.id), name)}
                  />
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {others.length > 0 ? (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-primary underline underline-offset-2"
                aria-expanded={othersOpen}
                onClick={() => setOthersOpen((o) => !o)}
                data-testid="openings-others-toggle"
              >
                {t('openings.focus.other', { count: others.length })}
                <svg viewBox="0 0 24 24" className={clsx('h-4 w-4 transition-transform', othersOpen && 'rotate-180')} aria-hidden="true">
                  <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" />
                </svg>
              </button>
            ) : (
              <span />
            )}
            {actions}
          </div>

          {othersOpen && others.length > 0 && (
            <div className="flex flex-col gap-3" data-testid="openings-others">
              {others.map((s) => {
                const key = `${s.family}|${s.color}`;
                return (
                  <OpeningPatternCard
                    key={key}
                    summary={s}
                    expanded={expanded === key}
                    onToggle={() => setExpanded(expanded === key ? null : key)}
                    drillMap={drillsQuery.data}
                    onDrill={drill}
                  />
                );
              })}
            </div>
          )}
        </>
      )}

      {tour.active && <OpeningsTourCard step={tour.step} text={tourText} onNext={tour.next} />}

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
