import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSupporter } from '../../hooks/useSupporter';
import { GOLD_KEY, useGold } from '../../hooks/useGold';
import { useGoldMultiplier } from '../../hooks/useGoldMultiplier';
import { formatMultiplier } from '../../lib/gold';
import { setGoldAwardListener, useGoldStore, type GoldPop } from '../../state/goldStore';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { RankUpHost } from './RankUpHost';
import { AchievementGoldHost } from './AchievementGoldHost';

/**
 * Gold's effects layer (mounted once in AppShell):
 * - every payout (goldStore.award) sends a coin from the board (or the middle
 *   of the screen) into the visible gold chip, with a "+N" where it rose;
 *   mastery, a finished plan and purses send a burst; Barons get a shower of
 *   coins on every collection; a combo-boosted coin reads "+6 combo ×1.5";
 * - re-reads the balance a moment after payouts (the server's ledger is the
 *   balance), and celebrates back-pay the first time gold.state pays it;
 * - prefers-reduced-motion: no flight, the "+N" fades by the chip.
 */
export function GoldHost() {
  const { isSupporter } = useSupporter();
  const setBaron = useGoldStore((s) => s.setBaron);
  const pops = useGoldStore((s) => s.pops);
  const award = useGoldStore((s) => s.award);
  const qc = useQueryClient();
  const gold = useGold();
  // Today's gear and streak, so every coin is sized like the server pays it.
  useGoldMultiplier();

  useEffect(() => setBaron(isSupporter), [isSupporter, setBaron]);

  // Re-read the balance once the payouts' writes have landed, and once more
  // in case a queued drill write was still on its way.
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const clear = () => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    setGoldAwardListener(() => {
      clear();
      for (const ms of [2500, 8000]) timers.push(setTimeout(() => void qc.invalidateQueries({ queryKey: GOLD_KEY }), ms));
    });
    return () => {
      setGoldAwardListener(null);
      clear();
    };
  }, [qc]);

  // Back-pay lands once, on the first read after gold shipped.
  const [backpay, setBackpay] = useState(0);
  const celebrated = useRef(false);
  useEffect(() => {
    const paid = gold.data?.paid.find((p) => p.reason === 'backpay');
    if (!paid || celebrated.current) return;
    celebrated.current = true;
    setBackpay(paid.amount);
    // Already in the balance: animate it into the chip from zero.
    useGoldStore.setState({ display: Math.max(0, (gold.data?.balance ?? 0) - paid.amount) });
    award('backpay', paid.amount);
  }, [gold.data, award]);

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden="true">
        {pops.map((p) => (
          <FlyingCoins key={p.id} pop={p} />
        ))}
      </div>
      {backpay > 0 && <BackpayNotice amount={backpay} onClose={() => setBackpay(0)} />}
      <RankUpHost />
      <AchievementGoldHost />
    </>
  );
}

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function visibleRect(selector: string): DOMRect | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null) return r;
  }
  return null;
}

const center = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** One payout: a coin (or a burst) flying from the board into the chip, plus "+N". */
function FlyingCoins({ pop }: { pop: GoldPop }) {
  const t = useT();
  const land = useGoldStore((s) => s.land);
  const layer = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = layer.current;
    if (!root) return;
    const board = visibleRect('.cg-wrap');
    const from = board ? center(board) : { x: window.innerWidth / 2, y: window.innerHeight * 0.55 };
    const chip = visibleRect('[data-gold-chip]');
    const to = chip ? { x: chip.left + 10, y: center(chip).y } : { x: window.innerWidth - 40, y: 28 };
    const label = root.querySelector<HTMLElement>('[data-plus]');
    const coins = Array.from(root.querySelectorAll<HTMLElement>('[data-coin]'));
    const showers = Array.from(root.querySelectorAll<HTMLElement>('[data-shower]'));
    const done = () => land(pop.id);

    if (reducedMotion()) {
      if (label) {
        label.style.transform = `translate(${to.x + 24}px, ${to.y - 8}px)`;
        label.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 900 }).onfinish = done;
      } else done();
      return;
    }

    // A pop you can read (audit 4.1): it bounces in, holds over the board, then drifts up and fades.
    label?.animate(
      [
        { transform: `translate(${from.x}px, ${from.y}px) scale(0.5)`, opacity: 0 },
        { transform: `translate(${from.x}px, ${from.y - 44}px) scale(1.25)`, opacity: 1, offset: 0.14 },
        { transform: `translate(${from.x}px, ${from.y - 52}px) scale(1)`, opacity: 1, offset: 0.24 },
        { transform: `translate(${from.x}px, ${from.y - 60}px) scale(1)`, opacity: 1, offset: 0.72 },
        { transform: `translate(${from.x}px, ${from.y - 96}px) scale(0.95)`, opacity: 0 },
      ],
      { duration: 1600, easing: 'ease-out', fill: 'forwards' },
    );
    let left = coins.length;
    coins.forEach((el, i) => {
      const spread = coins.length > 1 ? (i - (coins.length - 1) / 2) * 26 : 0;
      const lift = 40 + (i % 3) * 18;
      const anim = el.animate(
        [
          { transform: `translate(${from.x}px, ${from.y}px) scale(0.4) rotate(0deg)`, opacity: 0 },
          { transform: `translate(${from.x + spread}px, ${from.y - lift}px) scale(1.2) rotate(90deg)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${to.x}px, ${to.y}px) scale(0.55) rotate(360deg)`, opacity: 0.9 },
        ],
        { duration: 780 + i * 60, delay: i * 45, easing: 'cubic-bezier(.45,0,.75,.55)', fill: 'forwards' },
      );
      anim.onfinish = () => {
        left -= 1;
        if (left === 0) done();
      };
    });
    if (!coins.length) done();
    showers.forEach((el, i) => {
      const x = ((i * 137) % 100) / 100;
      const sx = x * window.innerWidth;
      el.animate(
        [
          { transform: `translate(${sx}px, -40px) rotate(0deg)`, opacity: 1 },
          { transform: `translate(${sx + ((i % 2) * 2 - 1) * 40}px, ${window.innerHeight + 40}px) rotate(${540 + i * 40}deg)`, opacity: 0.8 },
        ],
        { duration: 1100 + (i % 5) * 140, delay: (i % 7) * 70, easing: 'cubic-bezier(.3,0,.8,.7)', fill: 'forwards' },
      );
    });
  }, [pop.id, land]);

  // A combo throws more coins, one more per rung (×1.2 → 3, ×1.5 → 4, ×2 → 5); a purse throws seven.
  const coins = pop.big ? 7 : pop.mult == null ? 1 : pop.mult >= 2 ? 5 : pop.mult >= 1.5 ? 4 : 3;
  const showers = pop.shower ? (pop.big ? 28 : 12) : 0;
  return (
    <div ref={layer} data-testid="gold-pop">
      {pop.amount > 0 && (
      <span
        data-plus=""
        className={`absolute left-0 top-0 -translate-x-1/2 whitespace-nowrap border-2 border-gold-dark bg-surface px-2.5 py-1 font-mono font-bold text-gold-dark shadow-[3px_3px_0_0_rgba(0,0,0,0.85)] ${pop.big ? 'text-3xl' : 'text-2xl'}`}
        style={{ opacity: 0 }}
      >
        +{pop.amount}
        {/* A purse the server paid says what it is (walkthrough F10): "+250 Baron's welcome". */}
        {pop.included && NAMED_POPS.has(pop.reason) && (
          <span className="ml-1.5 text-[0.55em] text-text-primary" data-testid="gold-pop-name">
            {t(`gold.reason.${pop.reason}` as MessageKey)}
          </span>
        )}
        {pop.mult != null && (
          <span className="ml-1.5 text-[0.8em] text-[#C2410C]" data-testid="gold-pop-combo">
            {t('gold.pop.combo', { mult: formatMultiplier(pop.mult) })}
          </span>
        )}
      </span>
      )}
      {Array.from({ length: coins }, (_, i) => (
        <span key={`c${i}`} data-coin="" className="absolute left-0 top-0 -ml-3 -mt-3" style={{ opacity: 0 }}>
          <CoinIcon className="h-6 w-6" />
        </span>
      ))}
      {Array.from({ length: showers }, (_, i) => (
        <span key={`s${i}`} data-shower="" className="absolute left-0 top-0" style={{ opacity: 0 }}>
          <CoinIcon className="h-5 w-5" />
        </span>
      ))}
    </div>
  );
}

/** Server-paid gold that arrives on its own, without a move the player just made. */
const NAMED_POPS = new Set<GoldPop['reason']>(['baron_bonus', 'rank', 'rent', 'treasure', 'bot_win', 'bot_repeat', 'daily_plan', 'achievement']);

function BackpayNotice({ amount, onClose }: { amount: number; onClose: () => void }) {
  const t = useT();
  useEffect(() => {
    const id = window.setTimeout(onClose, 9000);
    return () => window.clearTimeout(id);
  }, [onClose]);
  return (
    <div
      role="status"
      data-testid="gold-backpay"
      className="fixed bottom-4 left-1/2 z-[65] w-[min(92vw,26rem)] -translate-x-1/2 card flex items-start gap-3 border-gold-dark shadow-[4px_4px_0_rgb(var(--text-primary))]"
    >
      <CoinIcon className="mt-0.5 h-7 w-7 shrink-0" />
      <div className="flex flex-1 flex-col gap-1">
        <span className="label">{t('gold.backpay.title')}</span>
        <p className="text-sm text-text-primary">{t('gold.backpay.body', { count: amount })}</p>
      </div>
      <button type="button" className="btn-ghost text-xs" onClick={onClose}>
        {t('gold.ok')}
      </button>
    </div>
  );
}
