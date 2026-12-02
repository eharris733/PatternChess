// Feature 3: the weekly report's personal note (EmailData.note), read from
// email_notes for the player's current local week (week_start = the local
// Monday, YYYY-MM-DD; the report goes out on local Sunday, so that's six days
// back). The notes are written offline by scripts/email/notes.ts (Claude
// through the Claude Code CLI, or a template). No row = no note: the report
// renders without it. One batched statement per chunk of players.
import { localTime } from '../rules/time';
import type { NoteFacts } from '../templates/types';
import { allForUsers } from './batch';
import { weekStartOf } from './reportMath';
import type { ContentLoader } from './types';

interface NoteRow {
  user_id: string;
  week_start: string;
  body: string;
  source: string;
}

export const noteLoader: ContentLoader<'note'> = {
  field: 'note',
  kinds: ['weekly_report'],
  async load(db, rows, now) {
    const weekOf = new Map<string, string>();
    for (const r of rows) {
      const lt = localTime(now, r.facts.timezone);
      weekOf.set(r.userId, weekStartOf(lt.today, lt.isoDow));
    }
    const earliest = [...weekOf.values()].sort()[0];
    if (!earliest) return new Map();
    const found = await allForUsers<NoteRow>(
      db,
      [...weekOf.keys()],
      (ph) => `SELECT user_id, week_start, body, source FROM email_notes WHERE week_start >= ? AND user_id IN (${ph})`,
      [earliest],
    );
    const out = new Map<string, NoteFacts>();
    for (const n of found) {
      const body = n.body?.trim();
      if (!body || weekOf.get(n.user_id) !== n.week_start) continue;
      out.set(n.user_id, { body, source: n.source === 'claude' ? 'claude' : 'template' });
    }
    return out;
  },
};
