import { rpc } from '../../lib/api';
import type { GoldReason } from '../../lib/gold';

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
