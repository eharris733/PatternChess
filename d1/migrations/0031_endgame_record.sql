-- Endgames round of 2026-12-20. Additive.

-- The first real endgame a game reached and who was ahead in material then
-- (the player's side): '<type>:<level|ahead|behind>', 'none' when it never
-- got there, NULL until looked at (src/chess/endgameOfGame.ts). Feeds "You
-- lose 53% of level rook endgames" on /endgames.
ALTER TABLE games ADD COLUMN endgame TEXT;
CREATE INDEX games_user_no_endgame_idx ON games (user_id) WHERE endgame IS NULL;

-- Level endings the player went on to lose are offered again (the old re-check
-- retired every one that wasn't over +1.00).
UPDATE endgame_scenarios SET retired_at = NULL
 WHERE deserved_result = 'draw' AND actual_result = 'loss' AND retired_at IS NOT NULL
   AND verify_eval_cp BETWEEN -50 AND 100;
