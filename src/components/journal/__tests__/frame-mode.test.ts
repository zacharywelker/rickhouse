import { describe, expect, it } from "vitest";
import { addFailure, failedOf, frameMode } from "../frame-mode";

describe("frameMode", () => {
  const thumb = "bottles/thumbs/a.webp";
  it("shows the bottle shape with no photo", () => {
    expect(frameMode(null, true, [])).toEqual({ mode: "none", tile: null });
  });
  it("asks for a tile only for a cutout; an unknown flag counts as one", () => {
    expect(frameMode(thumb, true, [])).toEqual({ mode: "tile", tile: "bottles/tiles/a.webp" });
    expect(frameMode(thumb, null, []).mode).toBe("tile");
    expect(frameMode(thumb, false, [])).toEqual({ mode: "contain", tile: null });
  });
  it("a path with no thumbs folder has no tile", () => {
    expect(frameMode("bottles/a.png", true, [])).toEqual({ mode: "contain", tile: null });
  });
  it("falls back from a missing tile to the thumbnail, then to the bottle shape, and never back to the tile", () => {
    const tile = "bottles/tiles/a.webp";
    expect(frameMode(thumb, true, [tile]).mode).toBe("contain");
    expect(frameMode(thumb, true, [tile, thumb]).mode).toBe("none");
    expect(frameMode(thumb, true, [thumb, tile]).mode).toBe("none");
    expect(frameMode(thumb, true, [thumb]).mode).toBe("none");
  });
  it("a plain photo whose thumbnail fails ends on the bottle shape", () => {
    expect(frameMode(thumb, false, [thumb]).mode).toBe("none");
  });
  it("keeps every failure of a photo, ignores repeats, and a different photo starts clean", () => {
    const first = addFailure({ photo: null, paths: [] }, thumb, "bottles/tiles/a.webp");
    const both = addFailure(first, thumb, thumb);
    expect(failedOf(both, thumb)).toEqual(["bottles/tiles/a.webp", thumb]);
    expect(addFailure(both, thumb, thumb)).toBe(both);
    expect(failedOf(both, "bottles/thumbs/b.webp")).toEqual([]);
    expect(addFailure(both, "bottles/thumbs/b.webp", "bottles/tiles/b.webp").paths).toEqual(["bottles/tiles/b.webp"]);
  });
});
