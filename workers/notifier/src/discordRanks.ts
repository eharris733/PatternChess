// Rank-ups in #ranks-and-leaderboards: when a connected player reaches a new
// rank (Knight and up) or a Renown star, their knight is posted there. Checked
// hourly. The first check only records the rank. `announce = 0` is the player's
// off switch on /profile.
//
// At most once: the new rank is saved before posting and put back only when
// Discord refused the message.

import { rankFor, withRenown } from '../../../src/lib/knightRanks';
import { all, run } from './db';
import { count, defaultFetch, GOLD, sendMessage, wasRefused, type Fetch } from './discordApi';
import { loadFacts } from './discordLink';
import { knightPicture } from './knight/card';

/** Knight. The ranks before it come within days and would flood the channel. */
export const FIRST_ANNOUNCED_RANK = 5;
/** Most posts per hourly run; the rest follow an hour later. */
export const MAX_RANK_POSTS = 10;

export async function announceRanks(db: D1Database, webhook: string, now = new Date(), f: Fetch = defaultFetch): Promise<number> {
  const links = await all<{ user_id: string; discord_id: string; in_server: number; announce: number; rank: number | null }>(
    db,
    'SELECT user_id, discord_id, in_server, announce, rank FROM discord_links',
  );
  if (!links.length) return 0;
  const facts = await loadFacts(db, links.map((l) => l.user_id), now);
  const save = (userId: string, rank: number) => run(db, 'UPDATE discord_links SET rank = ? WHERE user_id = ?', [rank, userId]);
  let posted = 0;
  for (const l of links) {
    const player = facts.get(l.user_id);
    if (!player) continue;
    const r = rankFor(player);
    const level = r.number + r.renown;
    if (l.rank != null && level <= l.rank) continue;
    const quiet = l.rank == null || !l.in_server || !l.announce || level < FIRST_ANNOUNCED_RANK;
    if (!quiet && posted >= MAX_RANK_POSTS) continue;
    await save(l.user_id, level);
    if (quiet) continue;
    const { png } = await knightPicture(db, l.user_id, r.number);
    try {
      await sendMessage(
        f,
        'post a rank-up',
        webhook,
        'POST',
        {
          content: `<@${l.discord_id}> reached **${withRenown(r.current.name, r.renown)}**!`,
          embeds: [{ description: `${count(player.positions)} positions trained over ${count(player.activeDays)} days.`, color: GOLD, image: { url: 'attachment://knight.png' } }],
          allowed_mentions: { users: [l.discord_id] },
        },
        png,
      );
    } catch (err) {
      if (wasRefused(err)) await save(l.user_id, l.rank!);
      throw err;
    }
    posted++;
  }
  return posted;
}
