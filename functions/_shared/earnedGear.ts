/**
 * Earned gear and shown loadouts (2026-12-29, Baron round 2: one knight =
 * your avatar).
 *
 * - `grantEarnedGear`: the armory items that are never on the map (plus the
 *   starter Wooden Sword everyone gets, worn when the weapon slot is empty)
 *   (src/lib/equipment.ts `earned`): the old avatar's story skins, wings and
 *   crowns. A story item is granted once its challenger is beaten in The Lord
 *   of the Board (Apollyon's via his deal too), judged on the server's own
 *   bot_progress / story_state, so everyone who had it as an avatar part has
 *   it as gear and every future winner gets it. The Crown follows its old
 *   path rung (lifetime positions), or a Supporter already wearing it.
 *   Grants are idempotent (armory_items primary key). A granted item is worn
 *   at once when the player's saved avatar still wears the old part and that
 *   slot is empty, so nobody's picture loses it.
 * - `shownLoadouts`: what other players' knights show (worn items minus
 *   hidden slots), for leaderboard busts. Ids of items only, never of users.
 */
import { all, chunk, first, nowIso, placeholders, run, scalar } from './db';
import { hasSupporterPerks } from './supporterGrants';
import { trainingTotalsFor } from './rpc/profile';
import { ITEMS, SLOTS, itemById, type Item, type Slot } from '../../src/lib/equipment';
import type { AvatarParts } from '../../src/lib/avatar';
import { websiteAvatar } from './knightFaces';
import { STORY, storyRewardsEarned } from '../../src/bots/pathways';

const EARNED: readonly Item[] = ITEMS.filter((i) => i.earned);

/** The old avatar part each earned item replaces (its id is the same as the part's option id). */
function wearsOldPart(item: Item, avatar: AvatarParts | null): boolean {
  if (!avatar) return false;
  return avatar.outfit === item.id || avatar.back === item.id || avatar.accessory === item.id;
}

/** Grants every earned item the player qualifies for and doesn't own yet. Returns the new item ids. */
export async function grantEarnedGear(db: D1Database, userId: string): Promise<string[]> {
  const [ownedRows, beatenRows, deal, profile] = await Promise.all([
    all<{ item_id: string; equipped: number }>(db, 'SELECT item_id, equipped FROM armory_items WHERE user_id = ?', [userId]),
    all<{ bot_id: string }>(db, 'SELECT bot_id FROM bot_progress WHERE user_id = ? AND beaten_at IS NOT NULL', [userId]),
    first<{ deal_accepted_at: string | null }>(db, 'SELECT deal_accepted_at FROM story_state WHERE user_id = ? AND pathway_id = ?', [userId, STORY.id]),
    first<{ avatar: string | null }>(db, 'SELECT avatar FROM profiles WHERE id = ?', [userId]),
  ]);
  const owned = new Set(ownedRows.map((r) => r.item_id));
  const missing = EARNED.filter((i) => !owned.has(i.id));
  if (missing.length === 0) return [];

  // Apollyon's deal needs the lifetime solve count; read it only when it can matter.
  const solved = deal?.deal_accepted_at ? Number(await scalar<number>(db, 'SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?', [userId])) || 0 : 0;
  const story = storyRewardsEarned(new Set(beatenRows.map((r) => r.bot_id)), { dealAcceptedAt: deal?.deal_accepted_at ?? null, solved });
  const needsRung = missing.some((i) => i.earned && 'rung' in i.earned);
  const positions = needsRung ? (await trainingTotalsFor(db, userId)).positions : 0;
  let avatar: AvatarParts | null = null;
  try {
    avatar = websiteAvatar(profile?.avatar ? JSON.parse(profile.avatar) : null);
  } catch {
    avatar = null;
  }
  const supporter = missing.some((i) => i.earned && 'rung' in i.earned && wearsOldPart(i, avatar)) ? await hasSupporterPerks(db, userId) : false;

  const due = missing.filter((i) => {
    const e = i.earned!;
    if ('starter' in e) return true;
    if ('story' in e) return story.has(e.story);
    return positions >= e.rung || (supporter && wearsOldPart(i, avatar));
  });
  if (due.length === 0) return [];

  const wornSlots = new Set(ownedRows.filter((r) => r.equipped).map((r) => itemById(r.item_id)?.slot).filter((s): s is Slot => !!s));
  const now = nowIso();
  for (const item of due) {
    const e = item.earned!;
    // The starter sword is worn at once unless the knight already holds a weapon.
    const wear = ('starter' in e || wearsOldPart(item, avatar)) && !wornSlots.has(item.slot);
    if (wear) wornSlots.add(item.slot);
    const source = 'starter' in e ? 'starter' : 'story' in e ? `story:${e.story}` : `rung:${e.rung}`;
    await run(
      db,
      'INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, ?, 1, ?, ?, ?) ON CONFLICT DO NOTHING',
      [userId, item.id, wear ? 1 : 0, source, now],
    );
  }
  return due.map((i) => i.id);
}

/** Whether the player's saved avatar still wears an old part that is now gear they don't own (a cheap check before granting). */
export async function wearsUngrantedPart(db: D1Database, userId: string): Promise<boolean> {
  const row = await first<{ avatar: string | null }>(db, 'SELECT avatar FROM profiles WHERE id = ?', [userId]);
  let avatar: AvatarParts | null = null;
  try {
    avatar = websiteAvatar(row?.avatar ? JSON.parse(row.avatar) : null);
  } catch {
    return false;
  }
  const worn = EARNED.filter((i) => wearsOldPart(i, avatar));
  if (worn.length === 0) return false;
  const owned = await all<{ item_id: string }>(
    db,
    `SELECT item_id FROM armory_items WHERE user_id = ? AND item_id IN (${placeholders(worn.length)})`,
    [userId, ...worn.map((i) => i.id)],
  );
  return owned.length < worn.length;
}

function parseHidden(v: string | null): Slot[] {
  if (!v) return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.filter((x): x is Slot => SLOTS.includes(x as Slot)) : [];
  } catch {
    return [];
  }
}

/**
 * Each player's shown gear (worn item ids minus hidden slots), batched: one
 * query per 90 players. Players with nothing worn get [].
 */
export async function shownLoadouts(db: D1Database, userIds: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const ids of chunk([...new Set(userIds)], 90)) {
    const rows = await all<{ user_id: string; item_id: string; hidden_slots: string | null }>(
      db,
      `SELECT a.user_id, a.item_id, s.hidden_slots
         FROM armory_items a LEFT JOIN journey_state s ON s.user_id = a.user_id
        WHERE a.equipped = 1 AND a.user_id IN (${placeholders(ids.length)})`,
      ids,
    );
    for (const r of rows) {
      const item = itemById(r.item_id);
      if (!item || parseHidden(r.hidden_slots).includes(item.slot)) continue;
      const list = out.get(r.user_id) ?? [];
      // One per slot (the RPCs keep it so; a stray second row never draws twice).
      if (!list.some((id) => itemById(id)?.slot === item.slot)) list.push(item.id);
      out.set(r.user_id, list);
    }
  }
  return out;
}
