-- A label's photos: a gallery with one hero (design: docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md section 11.3).
-- expressions.photo_path and its two companions stay, as a pointer to the hero's file, until the phone app reads the gallery.
CREATE TABLE expression_photos (
  id serial PRIMARY KEY,
  expression_id integer NOT NULL REFERENCES expressions(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  thumb_path text,
  is_cutout boolean,
  caption text,
  is_hero boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX expression_photos_expression_idx ON expression_photos (expression_id);
--> statement-breakpoint
CREATE UNIQUE INDEX expression_photos_one_hero ON expression_photos (expression_id) WHERE is_hero;
--> statement-breakpoint
-- Each label's existing photo becomes its hero. The hero index makes this safe to run twice.
INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_cutout, is_hero, sort_order)
SELECT id, photo_path, photo_thumb_path, photo_is_cutout, true, 0
  FROM expressions
 WHERE photo_path IS NOT NULL
ON CONFLICT DO NOTHING;
