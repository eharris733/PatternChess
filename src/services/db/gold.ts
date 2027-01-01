import { rpc } from '../../lib/api';
import type { GoldBreakdown, GoldReason } from '../../lib/gold';
import type { PerkKind } from '../../lib/equipment';

/** Something gold.state just paid (back-pay, a rank's purse). */
export interface GoldPaidItem {
  reason: GoldReason;
  amount: number;
  /** The rank a purse was for. */
  rank?: number;
}

export interface GoldState {
  /** The player's gold (the server ledger's sum). */
  balance: number;
  /** The rank the server judged (src/lib/ranks.ts), 1-based. */
  rank: number;
  /** What this call just paid, to celebrate. */
  paid: GoldPaidItem[];
}

/** The balance, after the server pays anything owed (back-pay once, rank purses). */
export async function getGoldState(): Promise<GoldState> {
  const s = await rpc<GoldState>('gold.state');
  return { balance: Number(s?.balance ?? 0), rank: Number(s?.rank ?? 1), paid: Array.isArray(s?.paid) ? s.paid : [] };
}

/** The finished-plan bonus for `localDate` (0 when already paid or not done yet). */
export async function claimDailyGold(localDate: string): Promise<number> {
  const r = await rpc<{ gold: number }>('gold.claimDaily', { localDate });
  return Number(r?.gold ?? 0);
}

/** What a drill write paid (functions/_shared/gold.ts DrillGold): the server's numbers. */
export interface DrillGold {
  earned: number;
  reason: GoldReason | null;
  breakdown: GoldBreakdown | null;
  /** The combo after this drill. */
  combo: number;
}

function asBreakdown(b: unknown): GoldBreakdown | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  const n = (k: string) => Number(o[k] ?? 0) || 0;
  return { base: n('base'), gear: n('gear'), streak: n('streak'), combo: n('combo'), baron: n('baron'), total: n('total') };
}

/** Reads a drill RPC's `{ gold }` (an older server answered a bare number). */
export function drillGoldFrom(r: unknown): DrillGold | null {
  const g = (r as { gold?: unknown } | null)?.gold;
  if (g == null) return null;
  if (typeof g === 'number') return { earned: g, reason: null, breakdown: null, combo: 0 };
  if (typeof g !== 'object') return null;
  const o = g as Record<string, unknown>;
  return {
    earned: Number(o.earned ?? 0) || 0,
    reason: (o.reason as GoldReason | null) ?? null,
    breakdown: asBreakdown(o.breakdown),
    combo: Number(o.combo ?? 0) || 0,
  };
}

/** Today's multiplier, part by part (gold.multiplier). */
export interface GoldMultiplierState {
  baron: boolean;
  perks: Record<PerkKind, number>;
  /** Gear on a solved position, as a fraction. */
  gear: number;
  /** `today`: trained today already (the server's local day). */
  streak: { days: number; counted: number; bonus: number; today?: boolean };
  combo: { count: number; bonus: number };
}

export async function getGoldMultiplier(): Promise<GoldMultiplierState> {
  return rpc<GoldMultiplierState>('gold.multiplier');
}
