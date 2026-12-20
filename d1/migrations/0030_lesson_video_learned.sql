-- Feedback round of 2026-12-20. Additive.

-- Where the player stopped in the lesson's video (seconds into the video).
ALTER TABLE course_place ADD COLUMN video_at INTEGER;

-- Endgame lessons finished (/endgames "Learned"), on every device.
CREATE TABLE endgame_lessons_done (
  user_id  TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  lesson   TEXT NOT NULL,
  done_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson)
);
