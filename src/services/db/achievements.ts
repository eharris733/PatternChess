import { rpc } from '../../lib/api';

/** Fired by useAchievements once newly earned ids are recorded: the ready-to-collect list is read again. */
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

export interface AchievementPurse {
  id: string;
  amount: number;
}

export interface AchievementCollectState {
  /** Earned and waiting for Collect (the server counted it), biggest purse first. */
  ready: AchievementPurse[];
  /** Collected (or paid before the Collect step), newest first. */
  collected: Array<AchievementPurse & { at: string }>;
}

const purses = (v: unknown): AchievementPurse[] =>
  Array.isArray(v)
    ? v.flatMap((p) => (p && typeof p.id === 'string' ? [{ id: p.id as string, amount: Number(p.amount ?? 0) || 0 }] : []))
    : [];

/** What waits to be collected, and what was (achievements.ready). */
export async function getAchievementCollectState(): Promise<AchievementCollectState> {
  const d = await rpc<{ ready?: unknown; collected?: unknown } | null>('achievements.ready');
  const collected = Array.isArray(d?.collected)
    ? (d!.collected as Array<{ id?: unknown; amount?: unknown; at?: unknown }>).flatMap((c) =>
        typeof c?.id === 'string' ? [{ id: c.id, amount: Number(c.amount ?? 0) || 0, at: String(c.at ?? '') }] : [],
      )
    : [];
  return { ready: purses(d?.ready), collected };
}

export interface AchievementCollect {
  /** What this call paid, per achievement. */
  paid: AchievementPurse[];
  total: number;
  balance: number;
  /** What is still waiting after this call. */
  ready: AchievementPurse[];
}

/** Collects the named achievements' gold (achievements.collect; the server re-checks each and pays once). */
export async function collectAchievements(ids: string[]): Promise<AchievementCollect> {
  const d = await rpc<{ paid?: unknown; total?: unknown; balance?: unknown; ready?: unknown } | null>('achievements.collect', { ids });
  return { paid: purses(d?.paid), total: Number(d?.total ?? 0), balance: Number(d?.balance ?? 0), ready: purses(d?.ready) };
}
