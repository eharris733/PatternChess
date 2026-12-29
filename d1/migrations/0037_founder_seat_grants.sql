-- Founder seats for Barons by grant (2026-12-29): `founder_seats.source` may
-- also be 'grant', for players who are Barons through a supporter_grants row
-- (referral rewards, comps) and got their seat from the one-off
-- admin.backfillFounderSeats (functions/_shared/rpc/baron.ts).
--
-- SQLite can't change a CHECK in place, so the table is rebuilt with every
-- row, column, constraint and index of 0036. Nothing references
-- founder_seats. Additive in effect: every existing row carries over.
CREATE TABLE founder_seats_new (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  livemode INTEGER NOT NULL CHECK (livemode IN (0, 1)),
  seat INTEGER NOT NULL CHECK (seat BETWEEN 1 AND 100),
  source TEXT NOT NULL CHECK (source IN ('stripe', 'lifetime', 'apple', 'grant')),
  claimed_at TEXT NOT NULL,
  call_done_at TEXT,
  diagnosis_sent_at TEXT,
  UNIQUE (livemode, seat)
);

INSERT INTO founder_seats_new (user_id, livemode, seat, source, claimed_at, call_done_at, diagnosis_sent_at)
  SELECT user_id, livemode, seat, source, claimed_at, call_done_at, diagnosis_sent_at FROM founder_seats;

DROP TABLE founder_seats;
ALTER TABLE founder_seats_new RENAME TO founder_seats;
