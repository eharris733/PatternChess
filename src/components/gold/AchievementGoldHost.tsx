import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useAchievementCollect, useCollectedToastStore } from '../../hooks/useAchievementCollect';
import { useTrainingStore } from '../../state/trainingStore';
import { CoinIcon } from '../icons/CoinIcon';
import { TrophyIcon } from '../icons/TrophyIcon';
import { useT } from '../../i18n/useT';
import { ACHIEVEMENTS } from '../../lib/achievements';

const TITLE = new Map(ACHIEVEMENTS.map((a) => [a.id, a.title]));

const announcedKey = (uid: string) => `pc:ach-announced:${uid}`;

function readAnnounced(uid: string): string[] {
  try {
    const raw = localStorage.getItem(announcedKey(uid));
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeAnnounced(uid: string, ids: string[]): void {
  try {
    localStorage.setItem(announcedKey(uid), JSON.stringify([...new Set([...readAnnounced(uid), ...ids])]));
  } catch {
    /* private mode */
  }
}

/** Pages that already show what's ready (tiles, the trophy case): nothing to announce there. */
const SHOWS_READY = ['/dashboard', '/achievements'];

const TOAST_CLASS =
  'fixed left-1/2 top-[4.25rem] z-[65] w-[min(92vw,24rem)] -translate-x-1/2 card !p-3 sm:!p-4 flex items-center gap-3 border-gold-dark shadow-[4px_4px_0_rgb(var(--text-primary))] lg:left-auto lg:right-4 lg:top-4 lg:translate-x-0';

/**
 * Achievement toasts (mounted once by GoldHost; B1, 2027-01-01):
 * - a newly earned achievement is announced once, "ready to collect", with
 *   a Collect button (never mid-drill; never on the dashboard or
 *   /achievements, which list it themselves);
 * - a collect from anywhere lands as "+N gold" with what paid it, while the
 *   coins fly into the chip (useAchievementCollect).
 * Nothing pays on its own any more: gold comes only from Collect.
 */
export function AchievementGoldHost() {
  const t = useT();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const trainingPhase = useTrainingStore((s) => s.phase);
  const { ready, isPending, collect, collecting } = useAchievementCollect();
  const paid = useCollectedToastStore((s) => s.toast);
  const clearPaid = useCollectedToastStore((s) => s.clear);
  const [announce, setAnnounce] = useState<string[] | null>(null);

  const midDrill =
    (pathname.startsWith('/training') && trainingPhase !== 'complete' && trainingPhase !== 'empty') ||
    pathname.startsWith('/endgames') ||
    pathname.startsWith('/play/');
  const listsReady = SHOWS_READY.some((p) => pathname.startsWith(p));
  const readyKey = ready.map((r) => r.id).join(',');

  useEffect(() => {
    const uid = user?.id;
    if (!uid || isPending) return;
    const ids = readyKey ? readyKey.split(',') : [];
    const seen = readAnnounced(uid);
    const fresh = ids.filter((id) => !seen.includes(id));
    if (fresh.length === 0) return;
    if (listsReady) {
      // On screen already: counts as announced.
      writeAnnounced(uid, fresh);
      return;
    }
    if (midDrill) return;
    writeAnnounced(uid, fresh);
    setAnnounce(fresh);
  }, [user?.id, isPending, readyKey, listsReady, midDrill]);

  // What's announced but already collected (elsewhere) drops out.
  const waiting = (announce ?? []).filter((id) => ready.some((r) => r.id === id));
  useEffect(() => {
    if (announce && waiting.length === 0) setAnnounce(null);
  }, [announce, waiting.length]);
  useEffect(() => {
    if (!announce) return;
    const id = window.setTimeout(() => setAnnounce(null), 12_000);
    return () => window.clearTimeout(id);
  }, [announce]);
  useEffect(() => {
    if (!paid) return;
    const id = window.setTimeout(clearPaid, 7000);
    return () => window.clearTimeout(id);
  }, [paid, clearPaid]);

  if (paid) {
    return (
      <div role="status" data-testid="achievement-gold-toast" className={TOAST_CLASS}>
        <CoinIcon className="h-7 w-7 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="whitespace-nowrap font-mono text-base font-bold tabular-nums text-text-primary">
            {t('achGold.title', { gold: String(paid.gold) })}
          </span>
          <span className="label truncate" data-testid="achievement-gold-toast-name">
            {paid.names.length === 0
              ? t('achGold.body', { count: paid.count })
              : paid.count === 1
                ? paid.names[0]
                : t('achGold.named', { name: paid.names[0], count: paid.count - 1 })}
          </span>
        </div>
        <button type="button" className="btn-ghost shrink-0 text-xs" onClick={clearPaid}>
          {t('gold.ok')}
        </button>
      </div>
    );
  }

  if (waiting.length === 0 || midDrill) return null;
  const gold = ready.filter((r) => waiting.includes(r.id)).reduce((n, r) => n + r.amount, 0);
  const busy = waiting.some((id) => collecting.has(id));
  return (
    <div role="status" data-testid="achievement-ready-toast" className={TOAST_CLASS}>
      <TrophyIcon className="h-7 w-7 shrink-0 text-gold-dark" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold text-text-primary">{t('ach.ready.title', { count: waiting.length })}</span>
        <span className="label truncate" data-testid="achievement-ready-toast-name">
          {waiting.length === 1
            ? (TITLE.get(waiting[0]) ?? waiting[0])
            : t('achGold.named', { name: TITLE.get(waiting[0]) ?? waiting[0], count: waiting.length - 1 })}
        </span>
      </div>
      <button
        type="button"
        className="btn-primary !h-9 shrink-0 gap-1.5 whitespace-nowrap !px-3 text-xs"
        disabled={busy}
        onClick={() => void collect(waiting).then(() => setAnnounce(null))}
        data-testid="achievement-ready-collect"
      >
        <CoinIcon className="h-4 w-4" />
        {t('ach.collectGold', { gold: String(gold) })}
      </button>
      <button type="button" className="shrink-0 text-xs underline" onClick={() => setAnnounce(null)} data-testid="achievement-ready-later">
        {t('ach.later')}
      </button>
    </div>
  );
}
