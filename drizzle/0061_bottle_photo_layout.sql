-- A bottle's own order and hidden photos (phase 5C; design: docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md section 11.3).
-- A row refers to one of the bottle's own photos or one of its label's gallery photos, by foreign key, so a deleted photo takes
-- its row with it and label photos are shown by reference, never copied. A bottle with no rows keeps the default order: its own
-- photos, then the label's. Only a label photo can be hidden.
CREATE TABLE bottle_photo_layout (
  id serial PRIMARY KEY,
  bottle_id integer NOT NULL REFERENCES bottles(id) ON DELETE CASCADE,
  bottle_image_id integer REFERENCES bottle_images(id) ON DELETE CASCADE,
  label_photo_id integer REFERENCES expression_photos(id) ON DELETE CASCADE,
  position integer NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bottle_photo_layout_one_photo CHECK ((bottle_image_id IS NULL) <> (label_photo_id IS NULL)),
  CONSTRAINT bottle_photo_layout_hide_label_only CHECK (NOT hidden OR label_photo_id IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX bottle_photo_layout_bottle_idx ON bottle_photo_layout (bottle_id);
--> statement-breakpoint
CREATE UNIQUE INDEX bottle_photo_layout_image_unique ON bottle_photo_layout (bottle_id, bottle_image_id) WHERE bottle_image_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX bottle_photo_layout_label_unique ON bottle_photo_layout (bottle_id, label_photo_id) WHERE label_photo_id IS NOT NULL;
--> statement-breakpoint
-- The photo on a bottle's card: the first shown photo in its order. Candidates are its own photos (kind 0), its vintage's photo (1,
-- never hidden or placed by a layout until 5D) and its label's gallery (2). A layout row gives a photo its position; photos with no
-- row follow in the default order (own: primary first; label: hero first); hidden label photos are left out. The flag is the chosen
-- photo's own, so an unknown flag never borrows another photo's. src/lib/bottles/photo-layout.ts applies the same rule to the page.
CREATE FUNCTION bottle_hero_photo(p_bottle_id integer) RETURNS TABLE (thumb_path text, is_cutout boolean)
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
-- bottle_list: the card photo and its cutout flag come from the function. Every other column is as in 0050.
CREATE OR REPLACE VIEW "bottle_list" AS
SELECT b.id,
    b.status,
    b.is_open,
    b.fill_pct,
    b.price_paid,
    b.date_acquired,
    b.date_opened,
    b.is_favorite,
    b.store_id,
        CASE
            WHEN c.field_group = ANY (ARRAY['vodka'::text, 'amaro'::text, 'liqueur'::text]) THEN NULL::text
            ELSE COALESCE(r.name::text, b.batch)
        END AS batch,
        CASE
            WHEN c.field_group = ANY (ARRAY['vodka'::text, 'amaro'::text, 'liqueur'::text]) THEN NULL::integer
            ELSE COALESCE(r.release_year, b.release_year)
        END AS release_year,
        CASE
            WHEN c.field_group = ANY (ARRAY['vodka'::text, 'amaro'::text, 'liqueur'::text]) THEN false
            ELSE b.is_single_barrel
        END AS is_single_barrel,
        CASE
            WHEN c.field_group = ANY (ARRAY['vodka'::text, 'amaro'::text, 'liqueur'::text]) THEN false
            ELSE b.is_single_barrel_pick
        END AS is_single_barrel_pick,
        CASE
            WHEN c.field_group = ANY (ARRAY['vodka'::text, 'amaro'::text, 'liqueur'::text]) THEN NULL::text
            ELSE b.pick_name
        END AS pick_name,
    b.barrel_filled_on,
    b.bottled_on,
    e.id AS expression_id,
    e.name AS expression_name,
        CASE
            WHEN c.field_group = ANY (ARRAY['amaro'::text, 'liqueur'::text]) THEN e.proof
            ELSE COALESCE(b.proof, r.proof, e.proof)
        END AS proof,
        CASE
            WHEN c.field_group = ANY (ARRAY['amaro'::text, 'liqueur'::text]) THEN e.abv
            ELSE COALESCE(b.abv, r.abv, e.abv)
        END AS abv,
        CASE
            WHEN c.field_group = 'vodka'::text OR c.field_group = 'gin'::text AND NOT e.is_aged_gin THEN NULL::numeric
            WHEN c.field_group = ANY (ARRAY['amaro'::text, 'liqueur'::text]) THEN
            CASE
                WHEN e.is_aged THEN e.age_years
                ELSE NULL::numeric
            END
            WHEN b.age_years IS NOT NULL OR b.age_months IS NOT NULL OR b.age_days IS NOT NULL OR b.age_statement IS NOT NULL THEN b.age_years
            WHEN r.age_years IS NOT NULL OR r.age_months IS NOT NULL OR r.age_days IS NOT NULL OR r.age_statement IS NOT NULL THEN r.age_years
            ELSE e.age_years
        END::numeric(4,1) AS age_years,
        CASE
            WHEN c.field_group = 'vodka'::text OR c.field_group = 'gin'::text AND NOT e.is_aged_gin THEN NULL::text
            WHEN c.field_group = ANY (ARRAY['amaro'::text, 'liqueur'::text]) THEN
            CASE
                WHEN e.is_aged THEN e.age_statement
                ELSE NULL::text
            END
            WHEN b.age_years IS NOT NULL OR b.age_months IS NOT NULL OR b.age_days IS NOT NULL OR b.age_statement IS NOT NULL THEN b.age_statement
            WHEN r.age_years IS NOT NULL OR r.age_months IS NOT NULL OR r.age_days IS NOT NULL OR r.age_statement IS NOT NULL THEN r.age_statement
            ELSE e.age_statement
        END AS age_statement,
    b.proof IS NULL AND COALESCE(r.proof, e.proof) IS NOT NULL AS proof_inherited,
    c.field_group <> 'vodka'::text AND NOT (c.field_group = 'gin'::text AND NOT e.is_aged_gin) AND b.age_years IS NULL AND b.age_months IS NULL AND b.age_days IS NULL AND b.age_statement IS NULL AND (r.age_years IS NOT NULL OR r.age_months IS NOT NULL OR r.age_days IS NOT NULL OR r.age_statement IS NOT NULL OR e.age_years IS NOT NULL OR e.age_months IS NOT NULL OR e.age_days IS NOT NULL OR e.age_statement IS NOT NULL) AS age_inherited,
    COALESCE(r.msrp, e.msrp) AS msrp,
    br.id AS brand_id,
    br.name AS brand,
    c.id AS category_id,
    c.name AS category,
    c.field_group,
    s.name AS store,
    ( SELECT string_agg(d.name::text, ', '::text ORDER BY ed."position") AS string_agg
           FROM expression_distilleries ed
             JOIN distilleries d ON d.id = ed.distillery_id
          WHERE ed.expression_id = e.id) AS distilleries,
    ( SELECT string_agg(f.name::text, ', '::text ORDER BY ef."position") AS string_agg
           FROM expression_finishes ef
             JOIN finishes f ON f.id = ef.finish_id
          WHERE ef.expression_id = e.id) AS finishes,
    ( SELECT round(avg(tn.rating), 1) AS round
           FROM tasting_notes tn
          WHERE tn.bottle_id = b.id) AS avg_rating,
    hero.thumb_path AS thumb_path,
    (((((((((((setweight(to_tsvector('english'::regconfig, COALESCE(br.name::text, ''::text)), 'A'::"char") || setweight(to_tsvector('english'::regconfig, COALESCE(e.name::text, ''::text)), 'A'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(r.name::text, b.batch, ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(b.pick_name, ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(b.picked_by, ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(b.age_statement, r.age_statement, e.age_statement, ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(c.name::text, ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(s.name::text, ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(( SELECT string_agg(d.name::text, ' '::text) AS string_agg
           FROM expression_distilleries ed
             JOIN distilleries d ON d.id = ed.distillery_id
          WHERE ed.expression_id = e.id), ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(( SELECT string_agg(f.name::text, ' '::text) AS string_agg
           FROM expression_finishes ef
             JOIN finishes f ON f.id = ef.finish_id
          WHERE ef.expression_id = e.id), ''::text)), 'B'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(e.description, ''::text)), 'C'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(b.notes, ''::text)), 'C'::"char")) || setweight(to_tsvector('english'::regconfig, COALESCE(( SELECT string_agg(concat_ws(' '::text, tn.nose, tn.palate, tn.finish, tn.overall), ' '::text) AS string_agg
           FROM tasting_notes tn
          WHERE tn.bottle_id = b.id), ''::text)), 'C'::"char") AS search,
    concat_ws(' '::text, br.name::text, e.name::text, COALESCE(r.name::text, b.batch), b.pick_name, b.picked_by, COALESCE(b.age_statement, r.age_statement, e.age_statement), c.name::text, s.name::text, ( SELECT string_agg(d.name::text, ' '::text) AS string_agg
           FROM expression_distilleries ed
             JOIN distilleries d ON d.id = ed.distillery_id
          WHERE ed.expression_id = e.id), ( SELECT string_agg(f.name::text, ' '::text) AS string_agg
           FROM expression_finishes ef
             JOIN finishes f ON f.id = ef.finish_id
          WHERE ef.expression_id = e.id), e.description, b.notes, ( SELECT string_agg(concat_ws(' '::text, tn.nose, tn.palate, tn.finish, tn.overall), ' '::text) AS string_agg
           FROM tasting_notes tn
          WHERE tn.bottle_id = b.id)) AS search_text,
    b.owner_id,
    ( SELECT jsonb_agg(jsonb_build_object('name', d.name::text, 'inferred', ed.is_inferred) ORDER BY ed."position") AS jsonb_agg
           FROM expression_distilleries ed
             JOIN distilleries d ON d.id = ed.distillery_id
          WHERE ed.expression_id = e.id) AS distillery_links,
        CASE
            WHEN c.field_group = 'vodka'::text OR c.field_group = 'gin'::text AND NOT e.is_aged_gin THEN NULL::integer
            WHEN c.field_group = ANY (ARRAY['amaro'::text, 'liqueur'::text]) THEN
            CASE
                WHEN e.is_aged THEN e.age_months
                ELSE NULL::integer
            END
            WHEN b.age_years IS NOT NULL OR b.age_months IS NOT NULL OR b.age_days IS NOT NULL OR b.age_statement IS NOT NULL THEN b.age_months
            WHEN r.age_years IS NOT NULL OR r.age_months IS NOT NULL OR r.age_days IS NOT NULL OR r.age_statement IS NOT NULL THEN r.age_months
            ELSE e.age_months
        END AS age_months,
        CASE
            WHEN c.field_group = 'vodka'::text OR c.field_group = 'gin'::text AND NOT e.is_aged_gin THEN NULL::integer
            WHEN c.field_group = ANY (ARRAY['amaro'::text, 'liqueur'::text]) THEN
            CASE
                WHEN e.is_aged THEN e.age_days
                ELSE NULL::integer
            END
            WHEN b.age_years IS NOT NULL OR b.age_months IS NOT NULL OR b.age_days IS NOT NULL OR b.age_statement IS NOT NULL THEN b.age_days
            WHEN r.age_years IS NOT NULL OR r.age_months IS NOT NULL OR r.age_days IS NOT NULL OR r.age_statement IS NOT NULL THEN r.age_days
            ELSE e.age_days
        END AS age_days,
    b.release_id,
        CASE
            WHEN c.field_group = ANY (ARRAY['vodka'::text, 'amaro'::text, 'liqueur'::text]) THEN NULL::citext
            ELSE r.name
        END AS release_name,
    hero.is_cutout AS thumb_is_cutout
   FROM bottles b
     JOIN expressions e ON e.id = b.expression_id
     JOIN brands br ON br.id = e.brand_id
     JOIN categories c ON c.id = e.category_id
     LEFT JOIN stores s ON s.id = b.store_id
     LEFT JOIN expression_releases r ON r.id = b.release_id
     LEFT JOIN LATERAL bottle_hero_photo(b.id) hero(thumb_path, is_cutout) ON true;
