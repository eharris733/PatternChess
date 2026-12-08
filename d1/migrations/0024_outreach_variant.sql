-- Which message variant a win-back send used (src/content/outreachTemplates.ts
-- ids such as "demo_only/fact/a"), so replies and returns can be compared per
-- variant. Additive; NULL for sends before 2026-12-06.
ALTER TABLE lead_outreach ADD COLUMN variant TEXT;
