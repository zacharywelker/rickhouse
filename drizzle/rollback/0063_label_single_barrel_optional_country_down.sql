-- Undoes drizzle/0063_label_single_barrel_optional_country.sql. Not run by the migrator; run by hand after a backup.
-- A distillery with no country gets USA again (the old default), and the label flag is dropped.
UPDATE distilleries SET country = 'USA' WHERE country IS NULL;
ALTER TABLE distilleries ALTER COLUMN country SET DEFAULT 'USA';
ALTER TABLE distilleries ALTER COLUMN country SET NOT NULL;
ALTER TABLE expressions DROP COLUMN always_single_barrel;
