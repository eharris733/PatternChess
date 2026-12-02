-- Win-back leads that can't be messaged (2026-12-02). A row means "stop
-- trying": Lichess answered "The message was rejected" (the player doesn't
-- accept new messages; `admin.sendLichessMessage` records it), or the admin
-- marked the lead by hand (`admin.markUnreachable`, e.g. chess.com messages
-- closed). Kept apart from lead_outreach so the Contacted tab and the daily
-- Lichess cap only count real sends. D1-native, additive; numbered 0017 to
-- stay clear of the email-v2 branch's 0013-0016.
CREATE TABLE IF NOT EXISTS lead_unreachable (
  lead_key  TEXT PRIMARY KEY NOT NULL,
  reason    TEXT NOT NULL CHECK (reason IN ('lichess_closed', 'manual')),
  marked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
