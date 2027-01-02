import { create } from 'zustand';
import {
  COMBO_REASONS,
  GOLD_RATES,
  comboBonus,
  payoutBreakdown,
  streakApplies,
  type GoldBreakdown,
  type GoldReason,
} from '../lib/gold';
import { goldBonusFor, type PerkKind } from '../lib/equipment';
import { playSound } from '../lib/sounds';
import { track } from '../lib/analytics';

/**
 * The client half of gold (src/lib/gold.ts): every payout the server makes is
 * mirrored here the moment it happens, so a coin can fly to the gold chip
 * before the write lands. The server's ledger stays the balance: `display`
 * follows `syncBalance` (gold.state) and only runs ahead between a payout and
 * the next read.
 *
 * Multipliers: `mult` mirrors gold.multiplier (gear, the streak the server
 * counts) and `combo` the server's combo, so a drill's coin shows its real
 * size at once; when the drill's write answers, `settle` swaps the guess for
 * the server's breakdown (the session tally only ever shows server numbers
 * once they're in) and takes the server's combo.
 */
export interface GoldPop {
  id: number;
  amount: number;
  reason: GoldReason;
  /** Mastery, a finished plan, a rank purse: a bigger burst. */
  big: boolean;
  /** Barons get a coin shower on every collection. */
  shower: boolean;
  /** The combo's own multiplier (1 + combo bonus), shown as "combo ×1.5" on a drill solve it raised. */
  mult: number | null;
  /**
   * Gold the server already paid before this coin flew (an achievement payout,
   * back-pay, a purse, rent, a bot win): every balance read from now on holds
   * it, so reads leave it out until the coin lands and landing adds it once.
   * A drill's coin is the client's guess and is false.
   */
  included: boolean;
}

/** One payout of this session, part by part (src/lib/gold.ts GoldBreakdown). */
export interface SessionEntry extends GoldBreakdown {
  reason: GoldReason;
  /** True once the server's breakdown replaced the client's guess. */
  settled: boolean;
  /** What paid it, by name (the achievements a payout was for), for the tally's line. */
  names?: string[];
}

/** What gold.multiplier said (src/services/db/gold.ts). */
export interface MultiplierMirror {
  perks: Record<PerkKind, number> | null;
  streakDays: number;
  streakBonus: number;
  /** Trained today already, so the streak's next day is tomorrow. */
  streakToday?: boolean;
}

/** Big events get the bigger burst and chime. */
const BIG: ReadonlySet<GoldReason> = new Set(['mastery', 'endgame_mastery', 'daily_plan', 'course', 'bot_win', 'rank', 'backpay', 'treasure', 'baron_bonus', 'achievement']);

interface GoldStoreState {
  /** Barons earn double (payout); set by GoldHost from useSupporter. */
  baron: boolean;
  /** Coins in flight. */
  pops: GoldPop[];
  /** What the chip shows; null until the first gold.state read. */
  display: number | null;
  /**
   * Gold the server paid that waits for a reveal before its coin flies (a
   * treasure square): balance reads leave it out until `awardGold` takes it.
   */
  held: number;
  /** When the last coin landed (a read right after may not include it yet). */
  lastLandAt: number;
  /** This training session's payouts, by entry id (the complete screen's tally). */
  session: Record<number, SessionEntry>;
  /** First-try drill solves in a row (the server's profiles.gold_combo, mirrored). */
  combo: number;
  /** Bumped on every local combo change, so a late server answer never undoes a newer one. */
  comboSeq: number;
  /** Today's gear and streak (gold.multiplier). */
  mult: MultiplierMirror;
  setBaron: (baron: boolean) => void;
  setMultiplier: (m: MultiplierMirror & { combo: number }) => void;
  /**
   * A payout: the server's breakdown or amount when it already paid (the coin
   * is then `included`), else the client's own guess. Returns a token for `settle`.
   */
  award: (reason: GoldReason, paid?: number | GoldBreakdown, names?: string[]) => GoldAwardToken | null;
  /** A coin shower with no gold (a new Baron). */
  shower: () => void;
  /** The drill write answered: its real breakdown (null = it paid nothing) and the server's combo. */
  settle: (token: GoldAwardToken | null, breakdown: GoldBreakdown | null, combo?: number) => void;
  /** A coin reached the chip. */
  land: (id: number) => void;
  /** A first-try miss: the combo starts over. */
  miss: () => void;
  resetSession: () => void;
  /** The server's balance (gold.state). */
  syncBalance: (balance: number) => void;
  /** Gold just spent (a map jump, the blacksmith): the counter drops now, and the next sync is the truth. */
  spend: (amount: number) => void;
}

export interface GoldAwardToken {
  id: number;
  seq: number;
}

let nextId = 1;
/** Set by GoldHost: re-read the balance a moment after a payout lands. */
let onAward: (() => void) | null = null;
export function setGoldAwardListener(fn: (() => void) | null): void {
  onAward = fn;
}

/** Payouts that aren't a solve, so they don't raise the clink's pitch. */
const NOT_SOLVES = new Set<GoldReason>(['daily_plan', 'rank', 'backpay', 'treasure', 'rent', 'baron_bonus', 'jump', 'upgrade', 'achievement', 'cosmetic', 'duel_hint', 'duel_takeback']);

const flat = (amount: number): GoldBreakdown => ({ base: amount, gear: 0, streak: 0, combo: 0, baron: 0, total: amount });

/** The bonuses a payout of `reason` gets right now, with `combo` the count after it. */
export function bonusesFor(reason: GoldReason, mult: MultiplierMirror, combo: number) {
  return {
    gear: mult.perks ? goldBonusFor(reason, mult.perks) : 0,
    streak: streakApplies(reason) ? mult.streakBonus : 0,
    combo: COMBO_REASONS.has(reason) ? comboBonus(combo) : 0,
  };
}

export const useGoldStore = create<GoldStoreState>((set, get) => ({
  baron: false,
  pops: [],
  display: null,
  held: 0,
  lastLandAt: 0,
  session: {},
  combo: 0,
  comboSeq: 0,
  mult: { perks: null, streakDays: 0, streakBonus: 0 },
  setBaron: (baron) => set((s) => (s.baron === baron ? s : { baron })),
  setMultiplier: ({ combo, ...mult }) =>
    set((s) => ({
      mult,
      // A fresh read is the truth unless a drill's write is still on its way.
      combo: Object.values(s.session).some((e) => !e.settled) ? s.combo : combo,
    })),
  award: (reason, paid, names) => {
    const { baron, combo, mult, comboSeq } = get();
    const drill = COMBO_REASONS.has(reason);
    const nextCombo = drill ? combo + 1 : combo;
    const bonuses = bonusesFor(reason, mult, nextCombo);
    const breakdown =
      typeof paid === 'object'
        ? paid
        : typeof paid === 'number'
          ? flat(paid)
          : payoutBreakdown(GOLD_RATES[reason as keyof typeof GOLD_RATES] ?? 0, { baron, ...bonuses });
    const gold = breakdown.total;
    if (!(gold > 0)) return null;
    const big = BIG.has(reason);
    const solve = !NOT_SOLVES.has(reason);
    const id = nextId++;
    const seq = drill ? comboSeq + 1 : comboSeq;
    set((s) => ({
      pops: [
        ...s.pops,
        { id, amount: gold, reason, big, shower: baron, mult: drill && bonuses.combo > 0 ? 1 + bonuses.combo : null, included: paid != null },
      ],
      session: { ...s.session, [id]: { ...breakdown, reason, settled: paid != null, ...(names?.length ? { names } : {}) } },
      combo: nextCombo,
      comboSeq: seq,
    }));
    playSound(big ? 'coinBig' : 'coin', { step: solve ? combo : 0 });
    track('gold_earned', { reason, amount: gold, baron, combo: drill ? nextCombo : undefined });
    onAward?.();
    return { id, seq };
  },
  settle: (token, breakdown, combo) =>
    set((s) => {
      const out: Partial<GoldStoreState> = {};
      if (token && s.session[token.id]) {
        const entry = s.session[token.id];
        out.session = { ...s.session, [token.id]: { ...(breakdown ?? flat(0)), reason: entry.reason, settled: true } };
      }
      // The server's combo wins unless another drill moved it since this one.
      if (combo != null && (!token || token.seq === s.comboSeq)) out.combo = combo;
      return out;
    }),
  land: (id) =>
    set((s) => {
      const pop = s.pops.find((p) => p.id === id);
      if (!pop) return s;
      return { pops: s.pops.filter((p) => p.id !== id), display: (s.display ?? 0) + pop.amount, lastLandAt: Date.now() };
    }),
  shower: () => {
    // A celebration with no gold in it (a new Baron, audit 4.9): the big burst and the shower, no "+N".
    const id = nextId++;
    set((s) => ({ pops: [...s.pops, { id, amount: 0, reason: 'baron_bonus', big: true, shower: true, mult: null, included: true }] }));
    playSound('coinBig', { step: 0 });
  },
  miss: () => set((s) => (s.combo ? { combo: 0, comboSeq: s.comboSeq + 1 } : s)),
  spend: (amount) => set((s) => ({ display: Math.max(0, (s.display ?? 0) - Math.max(0, amount)), lastLandAt: 0 })),
  resetSession: () => set({ session: {} }),
  syncBalance: (balance) =>
    set((s) => {
      // A read already holds gold the server paid for coins still in flight; they add it when they land.
      const flying = s.pops.reduce((sum, p) => sum + (p.included ? p.amount : 0), 0);
      const held = Math.max(0, balance - flying - s.held);
      // Settled (nothing in flight, nothing landed in the last few seconds): the server is the truth.
      const settled = s.pops.length === 0 && Date.now() - s.lastLandAt > 1500;
      const display = s.display == null || settled ? held : Math.max(s.display, held);
      return display === s.display ? s : { display };
    }),
}));

/** Pays gold from outside React (drill results, services). */
export function awardGold(reason: GoldReason, paid?: number | GoldBreakdown): GoldAwardToken | null {
  return useGoldStore.getState().award(reason, paid);
}

/** The session's payouts, summed for the tally. */
export interface SessionTotals {
  /** Per reason: how many payouts and their base gold. */
  lines: Array<{ reason: GoldReason; count: number; base: number; names: string[] }>;
  gear: number;
  streak: number;
  combo: number;
  baron: number;
  total: number;
}

export function sessionTotals(session: Record<number, SessionEntry>): SessionTotals {
  const by = new Map<GoldReason, { count: number; base: number; names: string[] }>();
  const t = { gear: 0, streak: 0, combo: 0, baron: 0, total: 0 };
  for (const e of Object.values(session)) {
    if (!(e.total > 0)) continue;
    const l = by.get(e.reason) ?? { count: 0, base: 0, names: [] };
    l.count += 1;
    l.base += e.base;
    if (e.names) l.names.push(...e.names);
    by.set(e.reason, l);
    t.gear += e.gear;
    t.streak += e.streak;
    t.combo += e.combo;
    t.baron += e.baron;
    t.total += e.total;
  }
  return { lines: [...by].map(([reason, l]) => ({ reason, ...l })), ...t };
}
