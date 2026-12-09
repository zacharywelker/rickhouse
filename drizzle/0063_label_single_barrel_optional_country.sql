-- A label can be always single barrel (Russell's Reserve Single Barrel, for one): the flag lives on the label, beside Cask Strength, and
-- the labels list shows it. A bottle keeps its own Single Barrel tick; Add Bottle starts it ticked for such a label.
ALTER TABLE expressions ADD COLUMN always_single_barrel boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- A distillery's country is optional now: nothing is assumed, so one with no country reads blank wherever its place is shown.
-- Existing rows keep what they have (a typed USA cannot be told from a defaulted one).
ALTER TABLE distilleries ALTER COLUMN country DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE distilleries ALTER COLUMN country DROP DEFAULT;
