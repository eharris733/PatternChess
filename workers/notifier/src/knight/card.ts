// The knight card on Discord: picture plus rank, flair, streak and the way to
// the next rank. Used by /knight, rank-up posts and the weekly winners.

import { flairById } from '../../../../src/lib/flair';
import { itemById, loadoutFor, SLOTS, type Item, type Slot } from '../../../../src/lib/equipment';
import { rankFor, withRenown } from '../../../../src/lib/knightRanks';
import { all, first } from '../db';
import { count, GOLD, plain } from '../discordApi';
import { loadFacts, rolesFor, BARON_ROLE } from '../discordLink';
import { faceOf } from './face';
import { renderKnightPng } from './render';

/** A streak still counts as running this many days after the last training day (a freeze may cover the gap). */
const STREAK_GRACE_DAYS = 2;

/** SQL: the player's streak, 0 once it has clearly ended. Binds one date (`streakSince`). */
export const LIVE_STREAK_SQL = 'CASE WHEN last_drill_local_date >= ? THEN current_streak_days ELSE 0 END';
export const streakSince = (now: Date): string => new Date(now.getTime() - STREAK_GRACE_DAYS * 86_400_000).toISOString().slice(0, 10);

/** The gear a knight shows: worn, its slot not hidden, one per slot. */
async function shownGear(db: D1Database, userId: string): Promise<Item[]> {
  const rows = await all<{ item_id: string; hidden_slots: string | null }>(
    db,
    `SELECT a.item_id, s.hidden_slots FROM armory_items a
       LEFT JOIN journey_state s ON s.user_id = a.user_id
      WHERE a.user_id = ? AND a.equipped = 1`,
    [userId],
  );
  const hidden = JSON.parse(rows[0]?.hidden_slots ?? '[]') as Slot[];
  const bySlot = new Map<Slot, Item>();
  for (const r of rows) {
    const item = itemById(r.item_id);
    if (item && !hidden.includes(item.slot) && !bySlot.has(item.slot)) bySlot.set(item.slot, item);
  }
  return SLOTS.flatMap((s) => bySlot.get(s) ?? []);
}

export async function knightPicture(db: D1Database, userId: string, rank: number): Promise<{ png: Uint8Array; gear: Item[] }> {
  const [row, gear] = await Promise.all([first<{ avatar: string | null }>(db, 'SELECT avatar FROM profiles WHERE id = ?', [userId]), shownGear(db, userId)]);
  return { png: await renderKnightPng({ ...faceOf(row?.avatar ?? null, userId), loadout: loadoutFor(gear), rank }), gear };
}

const days = (n: number) => `${count(n)} ${n === 1 ? 'day' : 'days'}`;

export async function knightCard(db: D1Database, userId: string, name: string, now: Date): Promise<{ embed: object; png: Uint8Array }> {
  const facts = (await loadFacts(db, [userId], now)).get(userId);
  if (!facts) throw new Error('no profile');
  const rank = rankFor(facts);
  const [streak, picture] = await Promise.all([
    first<{ n: number }>(db, `SELECT ${LIVE_STREAK_SQL} AS n FROM profiles WHERE id = ?`, [streakSince(now), userId]),
    knightPicture(db, userId, rank.number),
  ]);
  const roles = rolesFor(facts);
  const flair = flairById(facts.flair)?.title;
  const titles = [`**${withRenown(rank.current.name, rank.renown)}**`, flair && roles.includes(flair) ? flair : null, facts.baron ? BARON_ROLE : null];
  const toGo = [rank.positionsToNext && `${count(rank.positionsToNext)} positions`, rank.daysToNext && days(rank.daysToNext)].filter(Boolean).join(' and ');
  const fields = [
    { name: 'Streak', value: days(streak?.n ?? 0), inline: true },
    { name: 'Positions trained', value: count(facts.positions), inline: true },
    ...(rank.next ? [{ name: `Next: ${rank.next.name}`, value: `${toGo} to go`, inline: false }] : []),
    ...(picture.gear.length ? [{ name: 'Wearing', value: picture.gear.map((i) => i.name).join(', '), inline: false }] : []),
  ];
  return {
    embed: { title: `${plain(name)}'s knight`, description: titles.filter(Boolean).join(' · '), color: GOLD, fields, image: { url: 'attachment://knight.png' } },
    png: picture.png,
  };
}
