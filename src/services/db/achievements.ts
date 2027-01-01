import { rpc } from '../../lib/api';

/** Fired by useAchievements once newly earned ids are recorded: AchievementGoldHost then asks for their gold. */
export const ACHIEVEMENTS_RECORDED_EVENT = 'pc:ach-recorded';

/** Records newly earned achievement ids (achievements.record; idempotent server-side). */
export async function recordAchievements(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await rpc('achievements.record', { ids });
}

export interface AchievementRarity {
  /** Players counted (trained at least once). */
  players: number;
  /** Achievement id → % of those players who have it (empty while the sample is small). */
  pct: Record<string, number>;
}

/** Share of players holding each achievement (functions/_shared/rpc/achievements.ts, cached 1 h). */
export async function getAchievementRarity(): Promise<AchievementRarity> {
  const data = await rpc<{ players?: number; pct?: Record<string, number> } | null>('achievements.rarity');
  return { players: data?.players ?? 0, pct: data?.pct ?? {} };
}

export interface AchievementPayout {
  /** What this call paid, per achievement. */
  paid: { id: string; amount: number }[];
  total: number;
  balance: number;
}

/** Pays the gold of every held achievement not paid yet (achievements.payout; the server verifies). */
export async function payoutAchievements(): Promise<AchievementPayout> {
  const d = await rpc<Partial<AchievementPayout> | null>('achievements.payout');
  return { paid: d?.paid ?? [], total: Number(d?.total ?? 0), balance: Number(d?.balance ?? 0) };
}
