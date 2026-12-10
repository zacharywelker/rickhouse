-- Undoes drizzle/0064_place_coordinates.sql. Not run by the migrator; run by hand after a backup.
-- Drops the coordinates from the four tables and the place from cooperages (the checks go with their columns). Pins and a cooperage's
-- place are lost; nothing else refers to them.
ALTER TABLE stores DROP COLUMN latitude, DROP COLUMN longitude;
ALTER TABLE cooperages DROP COLUMN latitude, DROP COLUMN longitude, DROP COLUMN city, DROP COLUMN state, DROP COLUMN country;
ALTER TABLE distilleries DROP COLUMN latitude, DROP COLUMN longitude;
ALTER TABLE companies DROP COLUMN latitude, DROP COLUMN longitude;
