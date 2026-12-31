-- Undoes drizzle/0066_inferred_mashbills.sql. Not run by the migrator; run by hand after a backup.
-- Drops the inferred mark from mashbill links (it is lost) and adds the old free-text "style" column back, empty: its old values are
-- not restored, and nothing reads it.
-- This does not touch Drizzle's history. Before applying 0066 again, forget that it ran by running this statement:
--   DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1798690000000;
ALTER TABLE expression_mashbills DROP COLUMN is_inferred;
--> statement-breakpoint
ALTER TABLE mashbills ADD COLUMN style citext;
