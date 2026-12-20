import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuotaGuard } from '../hooks/useDailyQuota';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { Skeleton } from '../components/Skeleton';
import { OpeningCard, OpeningDetail, type OpeningEntry } from '../components/openings/OpeningCard';
import { trainableLeaks, type DeviationLeak } from '../chess/openingDeviation';
import { formatOpeningDisplay } from '../chess/openingNames';
import { useOpeningDeviations } from '../hooks/useOpeningDeviations';
import { useDrillsOfKind } from '../hooks/useDrillsOfKind';
import { useOpeningFocus } from '../hooks/useOpeningFocus';
import { useOpeningTable } from '../hooks/useOpeningTable';
import { useAuth } from '../auth/useAuth';
import { recordOpeningReview } from '../lib/openingReviews';
import type { Blunder } from '../models/blunder';
import { openingKey } from '../lib/openingFocus';
import { TOP_OPENINGS, wonPct } from '../lib/openingTable';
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

  const [othersOpen, setOthersOpen] = useState(false);
  const query = useOpeningDeviations();
  const drillsQuery = useDrillsOfKind('opening');
  const { table, isPending: tablePending } = useOpeningTable();
  const focus = useOpeningFocus();

  // Every opening, most played first; ones with no finished games in the
  // picked time controls come after those that have them.
  const entries = useMemo(() => {
    const summaries = new Map((query.data ?? []).map((s) => [openingKey(s.family, s.color), s] as const));
    const entry = (o: { key: string; family: string; color: 'white' | 'black'; games: number; wins?: number }): OpeningEntry => {
      const s = summaries.get(o.key);
      const leaks = s ? trainableLeaks(s) : [];
      return {
        key: o.key,
        family: o.family,
        color: o.color,
        name: familyName(o),
        games: o.games,
        wonPct: o.wins == null ? null : wonPct({ games: o.games, wins: o.wins }),
        leaks,
        drills: drillsFor(leaks, drillsQuery.data),
        checking: (s?.pendingEvals ?? 0) > 0,
      };
    };
    const played = (table?.rows ?? []).map(entry);
    const keys = new Set(played.map((e) => e.key));
    const rest = [...summaries]
      .filter(([key]) => !keys.has(key))
      .map(([key, s]) => entry({ key, family: s.family, color: s.color, games: s.games }))
      .sort((a, b) => b.games - a.games || a.key.localeCompare(b.key));
    return [...played, ...rest];
  }, [query.data, drillsQuery.data, table]);
  const top = entries.slice(0, TOP_OPENINGS);
  const others = entries.slice(TOP_OPENINGS).filter((e) => e.leaks.length > 0 || e.checking);

  const [params, setParams] = useSearchParams();
  const openKey = params.get('opening');
  const open = openKey ? (entries.find((e) => e.key === openKey) ?? null) : null;

  // Free players review openingsPerDay(level) openings a day (dailyLimit.ts).
  const { quota, guard } = useQuotaGuard();
  const openingsLocked = quota.openings.locked;
  const drill = (drills: Blunder[], label: string) => {
    if (!guard('openings')) return;
    recordOpeningReview(() => void refreshProfile());
    navigate('/training', { state: { blunderIds: drills.map((d) => d.id), focusLabel: label } });
  };

  const hasData = (query.data?.length ?? 0) > 0;
  const cardsReady = !tablePending && !query.isPending;
  const tcWords = table?.timeControls ? timeControlWords(table.timeControls, t, locale) : null;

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

  if (open) {
    const left = focus.stateOf(open.key) === 'out';
    return (
      <OpeningDetail
        key={open.key}
        entry={open}
        left={left}
        locked={openingsLocked}
        course={courseForOpening(open.family, open.color)}
        onDrill={(drills) => drill(drills, open.name)}
        onToggleLeft={() => focus.setState(open.key, left ? 'in' : 'out')}
      />
    );
  }

  const card = (e: OpeningEntry) => (
    <OpeningCard
      key={e.key}
      entry={e}
      left={focus.stateOf(e.key) === 'out'}
      onOpen={() => setParams({ opening: e.key })}
    />
  );

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="label">{t('nav.openings')}</span>
          <h1 className="heading-xl" data-testid="openings-heading">
            {tcWords ? t('openings.focus.titleIn', { tc: tcWords }) : t('openings.focus.title')}
          </h1>
        </div>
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
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <p className="text-text-primary text-sm">{t('openings.loadError')}</p>
      ) : entries.length === 0 ? (
        <div className="card flex flex-col gap-2" data-testid="openings-empty">
          <h2 className="heading-md">{t('openings.empty')}</h2>
          <p className="text-text-primary text-sm">{t('openings.emptyHelp')}</p>
          <Link to="/dashboard" className="pill self-start">
            {t('openings.goDashboard')}
          </Link>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2" data-testid="openings-top">
            {top.map(card)}
          </div>
          {others.length > 0 && (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-text-primary underline underline-offset-2"
              aria-expanded={othersOpen}
              onClick={() => setOthersOpen((o) => !o)}
              data-testid="openings-others-toggle"
            >
              {t('openings.focus.other', { count: others.length })}
              <svg viewBox="0 0 24 24" className={clsx('h-4 w-4 transition-transform', othersOpen && 'rotate-180')} aria-hidden="true">
                <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" />
              </svg>
            </button>
          )}
          {othersOpen && others.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2" data-testid="openings-others">
              {others.map(card)}
            </div>
          )}
        </>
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
