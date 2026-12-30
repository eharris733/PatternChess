import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { GOLD_KEY } from '../../hooks/useGold';
import { ACHIEVEMENTS_RECORDED_EVENT, payoutAchievements } from '../../services/db/achievements';
import { useGoldStore } from '../../state/goldStore';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';


/**
 * Achievement gold (2026-12-30; mounted once by GoldHost): asks the server
 * to pay what the player's achievements are owed (`achievements.payout`,
 * which verifies each one) once per tab session and whenever new ones are
 * recorded. The first call is the back-pay for achievements held before
 * gold. Anything paid flies into the chip with a burst, and a toast tallies
 * it ("+350 gold" / "From 6 achievements").
 */
export function AchievementGoldHost() {
  const t = useT();
  const { user } = useAuth();
  const qc = useQueryClient();
  const award = useGoldStore((s) => s.award);
  const [toast, setToast] = useState<{ gold: number; count: number } | null>(null);
  const inFlight = useRef(false);

  const collect = useCallback(async () => {
    if (!user || inFlight.current) return;
    inFlight.current = true;
    try {
      const r = await payoutAchievements();
      if (r.total > 0) {
        award('achievement', r.total);
        setToast({ gold: r.total, count: r.paid.length });
        void qc.invalidateQueries({ queryKey: GOLD_KEY });
      }
    } catch (err) {
      console.warn('[achievements] payout failed', err);
    } finally {
      inFlight.current = false;
    }
  }, [user, award, qc]);

  useEffect(() => {
    if (!user) return;
    const key = `pc:ach-payout:${user.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      /* private mode: ask anyway */
    }
    void collect();
  }, [user, collect]);

  useEffect(() => {
    const on = () => void collect();
    window.addEventListener(ACHIEVEMENTS_RECORDED_EVENT, on);
    return () => window.removeEventListener(ACHIEVEMENTS_RECORDED_EVENT, on);
  }, [collect]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(id);
  }, [toast]);

  if (!toast) return null;
  return (
    <div
      role="status"
      data-testid="achievement-gold-toast"
      className="fixed bottom-4 left-1/2 z-[65] w-[min(92vw,24rem)] -translate-x-1/2 card flex items-center gap-3 border-gold-dark shadow-[4px_4px_0_rgb(var(--text-primary))]"
    >
      <CoinIcon className="h-7 w-7 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="whitespace-nowrap font-mono text-base font-bold tabular-nums text-text-primary">
          {t('achGold.title', { gold: String(toast.gold) })}
        </span>
        <span className="label whitespace-nowrap">{t('achGold.body', { count: toast.count })}</span>
      </div>
      <button type="button" className="btn-ghost shrink-0 text-xs" onClick={() => setToast(null)}>
        {t('gold.ok')}
      </button>
    </div>
  );
}
