import { create } from 'zustand';
import { GOLD_RATES, payout, type GoldReason } from '../lib/gold';
import { playSound } from '../lib/sounds';
import { track } from '../lib/analytics';

/**
 * The client half of gold (src/lib/gold.ts): every payout the server makes is
 * mirrored here the moment it happens, so a coin can fly to the gold chip
 * before the write lands. The server's ledger stays the balance: `display`
 * follows `syncBalance` (gold.state) and only runs ahead between a payout and
 * the next read.
 */
export interface GoldPop {
  id: number;
  amount: number;
  reason: GoldReason;
  /** Mastery, a finished plan, a rank purse: a bigger burst. */
  big: boolean;
  /** Barons get a coin shower on every collection. */
  shower: boolean;
}

/** Big events get the bigger burst and chime. */
const BIG: ReadonlySet<GoldReason> = new Set(['mastery', 'endgame_mastery', 'daily_plan', 'course', 'bot_win', 'rank', 'backpay', 'treasure', 'baron_bonus']);

interface GoldStoreState {
  /** Barons earn double (payout); set by GoldHost from useSupporter. */
  baron: boolean;
  /** Coins in flight. */
  pops: GoldPop[];
  /** What the chip shows; null until the first gold.state read. */
  display: number | null;
  /** When the last coin landed (a read right after may not include it yet). */
  lastLandAt: number;
  /** This training session's gold, by reason (the complete screen's tally). */
  session: Partial<Record<GoldReason, number>>;
  /** First-try solves in a row (the coin's pitch climbs with it). */
  streak: number;
  setBaron: (baron: boolean) => void;
  /** A payout: `amount` when the server already said it, else the client's own rule. */
  award: (reason: GoldReason, amount?: number) => void;
  /** A coin reached the chip. */
  land: (id: number) => void;
  /** A miss: the run of solves starts over. */
  miss: () => void;
  resetSession: () => void;
  /** The server's balance (gold.state). */
  syncBalance: (balance: number) => void;
  /** Gold just spent (a map jump, the blacksmith): the counter drops now, and the next sync is the truth. */
  spend: (amount: number) => void;
}

let nextId = 1;
/** Set by GoldHost: re-read the balance a moment after a payout lands. */
let onAward: (() => void) | null = null;
export function setGoldAwardListener(fn: (() => void) | null): void {
  onAward = fn;
}

/** Payouts that aren't a solve, so they don't raise the clink's pitch. */
const NOT_SOLVES = new Set<GoldReason>(['daily_plan', 'rank', 'backpay', 'treasure', 'rent', 'baron_bonus', 'jump', 'upgrade']);

export const useGoldStore = create<GoldStoreState>((set, get) => ({
  baron: false,
  pops: [],
  display: null,
  lastLandAt: 0,
  session: {},
  streak: 0,
  setBaron: (baron) => set((s) => (s.baron === baron ? s : { baron })),
  award: (reason, amount) => {
    const { baron, streak } = get();
    const gold = amount ?? payout(GOLD_RATES[reason as keyof typeof GOLD_RATES] ?? 0, { baron });
    if (!(gold > 0)) return;
    const big = BIG.has(reason);
    const solve = !NOT_SOLVES.has(reason);
    set((s) => ({
      pops: [...s.pops, { id: nextId++, amount: gold, reason, big, shower: baron }],
      session: { ...s.session, [reason]: (s.session[reason] ?? 0) + gold },
      streak: solve ? s.streak + 1 : s.streak,
    }));
    playSound(big ? 'coinBig' : 'coin', { step: solve ? streak : 0 });
    track('gold_earned', { reason, amount: gold, baron });
    onAward?.();
  },
  land: (id) =>
    set((s) => {
      const pop = s.pops.find((p) => p.id === id);
      if (!pop) return s;
      return { pops: s.pops.filter((p) => p.id !== id), display: (s.display ?? 0) + pop.amount, lastLandAt: Date.now() };
    }),
  miss: () => set((s) => (s.streak ? { streak: 0 } : s)),
  spend: (amount) => set((s) => ({ display: Math.max(0, (s.display ?? 0) - Math.max(0, amount)), lastLandAt: 0 })),
  resetSession: () => set({ session: {}, streak: 0 }),
  syncBalance: (balance) =>
    set((s) => {
      // Settled (nothing in flight, nothing landed in the last few seconds): the server is the truth.
      const settled = s.pops.length === 0 && Date.now() - s.lastLandAt > 1500;
      const display = s.display == null || settled ? balance : Math.max(s.display, balance);
      return display === s.display ? s : { display };
    }),
}));

/** Pays gold from outside React (drill results, services). */
export function awardGold(reason: GoldReason, amount?: number): void {
  useGoldStore.getState().award(reason, amount);
}
