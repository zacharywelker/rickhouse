-- Undoes drizzle/0060_label_gallery.sql. Not run by the migrator; run by hand after a backup.
-- expressions.photo_path already points at each label's hero, so the label keeps its main photo. Every other gallery photo is
-- lost from the database; its file stays on the uploads volume.
DROP TABLE expression_photos;
