-- Hidden gear (2026-12-29, Baron round 2): slots the player hides on their
-- knight's picture. A hidden item stays worn (armory_items.equipped) and keeps
-- its perk in every gold calculation; only the drawing leaves it off.
-- JSON array of slot ids (src/lib/equipment.ts SLOTS), kept by armory.setHidden.
ALTER TABLE journey_state ADD COLUMN hidden_slots TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(hidden_slots));
