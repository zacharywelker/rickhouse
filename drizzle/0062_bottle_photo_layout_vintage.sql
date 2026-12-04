-- The vintage's photo joins a bottle's photo layout (phase 5D; design: docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md
-- section 11.3). A row may now refer to the photo of the vintage the bottle is from, by that vintage's id: a vintage's photo is a column
-- on expression_releases, not a row, so the reference is to the vintage itself. It counts only while the vintage is the bottle's current
-- release and has a photo (the card function joins on bottles.release_id), so a bottle moved to another vintage ignores the row and uses
-- it again if moved back. A vintage photo can be hidden, like a label photo; an own photo cannot.
ALTER TABLE bottle_photo_layout ADD COLUMN release_id integer REFERENCES expression_releases(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout DROP CONSTRAINT bottle_photo_layout_one_photo;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout DROP CONSTRAINT bottle_photo_layout_hide_label_only;
--> statement-breakpoint
ALTER TABLE bottle_photo_layout ADD CONSTRAINT bottle_photo_layout_one_photo CHECK (num_nonnulls(bottle_image_id, label_photo_id, release_id) = 1);
--> statement-breakpoint
ALTER TABLE bottle_photo_layout ADD CONSTRAINT bottle_photo_layout_hide_not_own CHECK (NOT hidden OR bottle_image_id IS NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX bottle_photo_layout_release_unique ON bottle_photo_layout (bottle_id, release_id) WHERE release_id IS NOT NULL;
--> statement-breakpoint
-- The card photo: as in 0061, except the vintage's photo now takes the position its layout row gives it and is left out when hidden.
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
      SELECT COALESCE(r.photo_thumb_path, r.photo_path), r.photo_is_cutout, l.position, 1, 0, 0, r.id
        FROM bottles b
        JOIN expression_releases r ON r.id = b.release_id
        LEFT JOIN bottle_photo_layout l ON l.bottle_id = b.id AND l.release_id = r.id
       WHERE b.id = p_bottle_id AND COALESCE(r.photo_thumb_path, r.photo_path) IS NOT NULL AND NOT COALESCE(l.hidden, false)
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
