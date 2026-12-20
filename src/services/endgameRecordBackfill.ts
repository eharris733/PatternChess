import { endgameOfPgn } from '../chess/endgameOfGame';
import { rpc } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import { currentUserId } from './db/currentUser';

const BATCH = 100;
/** Each game is a full replay (5 to 20 ms): let the page breathe every few. */
const YIELD_EVERY = 4;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let running = false;

/**
 * Looks at every game saved before `games.endgame` existed (new ones are
 * stamped at insert), a batch at a time, and refreshes the endgame numbers at
 * the end. Client CPU only. Stops on unmount and resumes next visit.
 */
export function startEndgameRecordBackfill(): () => void {
  if (running) return () => {};
  running = true;
  let stopped = false;
  void (async () => {
    let done = 0;
    try {
      if (!(await currentUserId())) return;
      while (!stopped) {
        const batch = await rpc<{ id: string; pgn: string; user_color: string }[]>('games.withoutEndgame', { limit: BATCH });
        const rows: { id: string; endgame: string }[] = [];
        for (let i = 0; i < batch.length; i++) {
          if (i % YIELD_EVERY === 0) await pause(0);
          if (stopped) return;
          rows.push({ id: batch[i].id, endgame: endgameOfPgn(batch[i].pgn, batch[i].user_color) ?? 'none' });
        }
        if (rows.length === 0 || (await rpc<number>('games.setEndgames', { rows })) === 0) break;
        done += rows.length;
        if (batch.length < BATCH) break;
        await pause(300);
      }
    } catch (err) {
      console.warn('[endgames] record backfill stopped', err);
    } finally {
      running = false;
      if (done > 0) void queryClient.invalidateQueries({ queryKey: ['games'] });
    }
  })();
  return () => {
    stopped = true;
  };
}
