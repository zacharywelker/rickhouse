-- Pins and maps (issue 393, slice 4a-1; design: docs/superpowers/specs/2026-12-08-maps-and-pins-design.md). A store, cooperage,
-- distillery or company can have a point on the map. The columns are managed by the server (a save that changes the place clears
-- them; a lookup of the place fills them), are nullable, and have no backfill. A cooperage also gets a place like a store's.
ALTER TABLE stores ADD COLUMN latitude double precision, ADD COLUMN longitude double precision;
--> statement-breakpoint
ALTER TABLE cooperages ADD COLUMN city text, ADD COLUMN state text, ADD COLUMN country text, ADD COLUMN latitude double precision, ADD COLUMN longitude double precision;
--> statement-breakpoint
ALTER TABLE distilleries ADD COLUMN latitude double precision, ADD COLUMN longitude double precision;
--> statement-breakpoint
ALTER TABLE companies ADD COLUMN latitude double precision, ADD COLUMN longitude double precision;
--> statement-breakpoint
ALTER TABLE stores
  ADD CONSTRAINT stores_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT stores_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT stores_coordinates_pair_check CHECK ((latitude IS NULL) = (longitude IS NULL));
--> statement-breakpoint
ALTER TABLE cooperages
  ADD CONSTRAINT cooperages_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT cooperages_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT cooperages_coordinates_pair_check CHECK ((latitude IS NULL) = (longitude IS NULL));
--> statement-breakpoint
ALTER TABLE distilleries
  ADD CONSTRAINT distilleries_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT distilleries_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT distilleries_coordinates_pair_check CHECK ((latitude IS NULL) = (longitude IS NULL));
--> statement-breakpoint
ALTER TABLE companies
  ADD CONSTRAINT companies_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT companies_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT companies_coordinates_pair_check CHECK ((latitude IS NULL) = (longitude IS NULL));
