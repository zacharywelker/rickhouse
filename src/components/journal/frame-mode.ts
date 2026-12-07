/** How a Journal bottle frame draws its photo. `failed` is the path of the image that did not load (a tile or the thumbnail itself). */
export type FrameMode = { mode: "none" | "tile" | "contain"; tile: string | null };

/**
 * A baked tile (bottle plus floor shadow, `tiles/` beside the thumbnail) exists only for a cutout, so it is asked for only when the photo is one
 * (`isCutout` null, not yet known, counts as one, as in the Collection). Any other photo is contained on the mat. An image that failed to load is
 * not tried again: a missing tile falls back to the contained thumbnail, a missing thumbnail to the bottle shape.
 */
export function frameMode(thumbPath: string | null, isCutout: boolean | null, failed: string | null): FrameMode {
  if (thumbPath === null) return { mode: "none", tile: null };
  const tile = (isCutout ?? true) && thumbPath.includes("/thumbs/") ? thumbPath.replace("/thumbs/", "/tiles/") : null;
  if (tile !== null && failed !== tile) return { mode: "tile", tile };
  return { mode: failed === thumbPath ? "none" : "contain", tile };
}
