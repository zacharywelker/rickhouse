-- A mashbill's family and style (design: docs/superpowers/specs/2026-12-28-mashbill-styles-design.md). NULL style_family means
-- "not calculated yet" and the text 'unknown' means calculated and unknown. scripts/migrate.ts recalculates every row with
-- style_picked = false on each start (src/lib/mashbill-styles/backfill.ts), so it also repairs rows an older release edited.
-- The old "style" column stays so this release can be rolled back; the next pull request drops it.
ALTER TABLE "mashbills" ADD COLUMN "style_family" text, ADD COLUMN "style_level" text, ADD COLUMN "style_picked" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- The five built-in Generic mashbills are picked styles; any other Generic mashbill (one the account added) is unknown.
UPDATE "mashbills" m SET "style_family" = s.family, "style_level" = s.level, "style_picked" = true
  FROM (VALUES
    ('High Rye', 'rye-recipe-bourbon', 'high-rye'),
    ('Low Rye', 'rye-recipe-bourbon', 'traditional-rye'),
    ('Wheated', 'wheated-bourbon', NULL),
    ('High Wheat', 'wheated-bourbon', 'high-wheat'),
    ('Four Grain', 'four-grain-bourbon', NULL)
  ) AS s(name, family, level)
 WHERE m."is_generic" AND m."name" = s.name::citext;
--> statement-breakpoint
UPDATE "mashbills" SET "style_family" = 'unknown' WHERE "is_generic" AND "style_family" IS NULL;
--> statement-breakpoint
-- A secret mashbill with no grains has nothing to calculate from, so its old style, when it names one of the five, is kept as picked.
UPDATE "mashbills" m SET "style_family" = s.family, "style_level" = s.level, "style_picked" = true
  FROM (VALUES
    ('High Rye', 'rye-recipe-bourbon', 'high-rye'),
    ('Low Rye', 'rye-recipe-bourbon', 'traditional-rye'),
    ('Wheated', 'wheated-bourbon', NULL),
    ('High Wheat', 'wheated-bourbon', 'high-wheat'),
    ('Four Grain', 'four-grain-bourbon', NULL)
  ) AS s(name, family, level)
 WHERE m."is_secret" AND m."style" IS NOT NULL AND m."style" = s.name::citext
   AND NOT EXISTS (SELECT 1 FROM "mashbill_grains" g WHERE g."mashbill_id" = m."id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "seed_generic_mashbills"(account integer) RETURNS void LANGUAGE sql AS $$
  INSERT INTO mashbills (owner_id, name, is_generic, style_family, style_level, style_picked)
  SELECT account, s.name, true, s.family, s.level, true
    FROM (VALUES
      (1, 'High Rye', 'rye-recipe-bourbon', 'high-rye'),
      (2, 'Low Rye', 'rye-recipe-bourbon', 'traditional-rye'),
      (3, 'Wheated', 'wheated-bourbon', NULL),
      (4, 'High Wheat', 'wheated-bourbon', 'high-wheat'),
      (5, 'Four Grain', 'four-grain-bourbon', NULL)
    ) AS s(position, name, family, level)
   WHERE NOT EXISTS (
     SELECT 1 FROM mashbills m WHERE m.owner_id = account AND (m.is_generic OR m.is_secret) AND m.name = s.name::citext
   )
   ORDER BY s.position;
$$;
