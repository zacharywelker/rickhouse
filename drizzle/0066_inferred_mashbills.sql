-- A label's link to a mashbill can say the mashbill was worked out rather than stated, as expression_distilleries.is_inferred does
-- for a distillery (design: docs/superpowers/specs/2026-12-28-mashbill-styles-design.md, "Inferred mashbills"). It is independent of
-- Secret, Generic and Partial. Until now a bottle page treated every Secret, Generic and Partial recipe as inferred.
ALTER TABLE "expression_mashbills" ADD COLUMN "is_inferred" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Links to a Secret mashbill that has grains were shown as inferred, so they start that way, Partial or not (a Secret + Partial recipe
-- keeps its look). Generic, Partial-only and recipe-less Secret links do not.
UPDATE "expression_mashbills" em SET "is_inferred" = true
  FROM "mashbills" m
 WHERE m."id" = em."mashbill_id" AND m."is_secret"
   AND EXISTS (SELECT 1 FROM "mashbill_grains" g WHERE g."mashbill_id" = m."id");
--> statement-breakpoint
-- The old free-text style (replaced by style_family and style_level in 0065); nothing reads it.
ALTER TABLE "mashbills" DROP COLUMN "style";
