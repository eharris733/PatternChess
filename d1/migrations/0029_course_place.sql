-- Where the player is inside a course's current lesson (2026-12-19): a lesson
-- left halfway opens again at the same move, on any device, and the plan shows
-- how far along it is. One row per course; finishing the lesson deletes it.
-- `chapter` is the chapter's index, `moves` the moves found in it, and
-- `found` / `total` the same count over the whole lesson. Additive.
CREATE TABLE course_place (
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  course_slug TEXT NOT NULL,
  day         INTEGER NOT NULL CHECK (day >= 1),
  chapter     INTEGER NOT NULL CHECK (chapter >= 0),
  moves       INTEGER NOT NULL CHECK (moves >= 0),
  found       INTEGER NOT NULL CHECK (found >= 0),
  total       INTEGER NOT NULL CHECK (total >= 1),
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, course_slug)
);
