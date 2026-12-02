// The email_sends log (0013 shape). A send inserts its row FIRST, as
// 'pending', so the id exists before rendering (tracked links carry it),
// then marks it 'sent' with the provider id and variant, or deletes it when
// delivery fails (so the next hour retries, as before 0013, and its dedupe
// key is freed). It is never deleted after delivery: a pending row left by a
// crash or a failed 'sent' update still counts as sent for spacing and
// dedupe, so never a double send.
//
// Every send carries a dedupe_key (rules/index.ts): the insert does nothing
// when the key is already used, and insertSend returns null = "already sent,
// skip" (an overlapping run, or a once-only email).

import { first, run } from './db';
import type { EmailKind } from './templates/types';

export interface SendLogRow {
  user_id: string;
  kind: EmailKind;
  to_email: string;
  provider_id?: string | null;
  variant?: string | null;
  meta?: Record<string, unknown> | null;
  dedupe_key?: string | null;
  holdout?: boolean;
  status?: 'pending' | 'sent';
}

/** Inserts a log row; returns its id, or null when dedupe_key was already used. */
export async function insertSend(db: D1Database, row: SendLogRow, now = new Date()): Promise<number | null> {
  const r = await first<{ id: number }>(
    db,
    `INSERT INTO email_sends (user_id, kind, to_email, provider_id, sent_at, variant, meta, dedupe_key, holdout, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [
      row.user_id,
      row.kind,
      row.to_email,
      row.provider_id ?? null,
      now.toISOString(),
      row.variant ?? null,
      row.meta ? JSON.stringify(row.meta) : null,
      row.dedupe_key ?? null,
      row.holdout ? 1 : 0,
      row.status ?? 'sent',
    ],
  );
  return r ? Number(r.id) : null;
}

/** A pending send went out. */
export async function markSent(
  db: D1Database,
  id: number,
  fields: { provider_id: string | null; variant: string | null },
): Promise<void> {
  await run(db, "UPDATE email_sends SET status = 'sent', provider_id = ?, variant = ? WHERE id = ?", [
    fields.provider_id,
    fields.variant,
    id,
  ]);
}

/** A pending send failed: forget it (frees the dedupe key; the next run retries). */
export async function dropSend(db: D1Database, id: number): Promise<void> {
  await run(db, "DELETE FROM email_sends WHERE id = ? AND status = 'pending'", [id]);
}
