-- Undoes drizzle/0065_mashbill_styles.sql. Not run by the migrator; run by hand after a backup.
-- Puts the function that gives a new account its generic mashbills back as it was in 0024, then drops the three columns. Every style
-- picked by hand is lost; calculated ones come back with the migration. The old "style" column was never touched.
CREATE OR REPLACE FUNCTION "seed_generic_mashbills"(account integer) RETURNS void LANGUAGE sql AS $$
  INSERT INTO mashbills (owner_id, name, is_generic)
  SELECT account, style, true
    FROM unnest(ARRAY['High Rye', 'Low Rye', 'Wheated', 'High Wheat', 'Four Grain']) AS style
   WHERE NOT EXISTS (
     SELECT 1 FROM mashbills m WHERE m.owner_id = account AND (m.is_generic OR m.is_secret) AND m.name = style::citext
   );
$$;
--> statement-breakpoint
ALTER TABLE mashbills DROP COLUMN style_family, DROP COLUMN style_level, DROP COLUMN style_picked;
