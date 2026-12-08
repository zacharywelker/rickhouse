/** How a Journal bottle frame draws its photo. `failed` holds every path of this photo that did not load (the tile, the thumbnail), so a fallback never goes back to what already failed. */
export type FrameMode = { mode: "none" | "tile" | "contain"; tile: string | null };

/**
 * A baked tile (bottle plus floor shadow, `tiles/` beside the thumbnail) exists only for a cutout, so it is asked for only when the photo is one
 * (`isCutout` null, not yet known, counts as one, as in the Collection). Any other photo is contained on the mat. An image that failed to load is
 * not tried again: a missing tile falls back to the contained thumbnail, a missing thumbnail to the bottle shape.
 */
export function frameMode(thumbPath: string | null, isCutout: boolean | null, failed: readonly string[]): FrameMode {
  if (thumbPath === null) return { mode: "none", tile: null };
  const tile = (isCutout ?? true) && thumbPath.includes("/thumbs/") ? thumbPath.replace("/thumbs/", "/tiles/") : null;
  if (failed.includes(thumbPath)) return { mode: "none", tile };
  if (tile !== null && !failed.includes(tile)) return { mode: "tile", tile };
  return { mode: "contain", tile };
}

/** The paths that did not load, kept with the photo they belong to: a different photo starts clean. */
export type Failures = { photo: string | null; paths: string[] };

export const failedOf = (failures: Failures, photo: string | null): readonly string[] => (failures.photo === photo ? failures.paths : []);

/** `path` failed to load for `photo`; failures of any other photo are dropped, and a repeat changes nothing (so no render loop). */
export function addFailure(failures: Failures, photo: string | null, path: string): Failures {
  const paths = failedOf(failures, photo);
  return paths.includes(path) ? failures : { photo, paths: [...paths, path] };
}
