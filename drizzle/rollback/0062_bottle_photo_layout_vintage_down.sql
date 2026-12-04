-- Undoes drizzle/0062_bottle_photo_layout_vintage.sql. Not run by the migrator; run by hand after a backup.
-- Puts the card function back as it was in 0061 (the vintage's photo is never placed or hidden), removes the rows that refer to a
-- vintage, and puts the two old checks back. A hidden vintage photo is shown again.
CREATE OR REPLACE FUNCTION bottle_hero_photo(p_bottle_id integer) RETURNS TABLE (thumb_path text, is_cutout boolean)
LANGUAGE sql STABLE AS $$
  SELECT c.path, c.cutout
    FROM (
      SELECT bi.thumb_path AS path, bi.is_cutout AS cutout, l.position AS pos, 0 AS kind_rank,
             CASE WHEN bi.is_primary THEN 0 ELSE 1 END AS w1, bi.sort_order AS w2, bi.id AS w3
        FROM bottle_images bi
        LEFT JOIN bottle_photo_layout l ON l.bottle_id = bi.bottle_id AND l.bottle_image_id = bi.id
       WHERE bi.bottle_id = p_bottle_id AND bi.thumb_path IS NOT NULL
      UNION ALL
      SELECT COALESCE(r.photo_thumb_path, r.photo_path), r.photo_is_cutout, NULL::integer, 1, 0, 0, r.id
        FROM bottles b
        JOIN expression_releases r ON r.id = b.release_id
       WHERE b.id = p_bottle_id AND COALESCE(r.photo_thumb_path, r.photo_path) IS NOT NULL
      UNION ALL
      SELECT COALESCE(ep.thumb_path, ep.file_path), ep.is_cutout, l.position, 2,
             CASE WHEN ep.is_hero THEN 0 ELSE 1 END, ep.sort_order, ep.id
        FROM bottles b
        JOIN expression_photos ep ON ep.expression_id = b.expression_id
        LEFT JOIN bottle_photo_layout l ON l.bottle_id = b.id AND l.label_photo_id = ep.id
       WHERE b.id = p_bottle_id AND NOT COALESCE(l.hidden, false)
    ) c
   ORDER BY COALESCE(c.pos, 2147483647), c.kind_rank, c.w1, c.w2, c.w3
   LIMIT 1
$$;
--> statement-breakpoint
DELETE FROM bottle_photo_layout WHERE release_id IS NOT NULL;
--> statement-breakpoint
DROP INDEX bottle_photo_layout_release_unique;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout DROP CONSTRAINT bottle_photo_layout_one_photo;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout DROP CONSTRAINT bottle_photo_layout_hide_not_own;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout DROP COLUMN release_id;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout ADD CONSTRAINT bottle_photo_layout_one_photo CHECK ((bottle_image_id IS NULL) <> (label_photo_id IS NULL));
--> statement-breakpoint
ALTER TABLE bottle_photo_layout ADD CONSTRAINT bottle_photo_layout_hide_label_only CHECK (NOT hidden OR label_photo_id IS NOT NULL);
