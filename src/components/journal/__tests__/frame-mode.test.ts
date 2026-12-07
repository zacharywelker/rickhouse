import { describe, expect, it } from "vitest";
import { frameMode } from "../frame-mode";

describe("frameMode", () => {
  const thumb = "bottles/thumbs/a.webp";
  it("shows the bottle shape with no photo", () => {
    expect(frameMode(null, true, null)).toEqual({ mode: "none", tile: null });
  });
  it("asks for a tile only for a cutout; an unknown flag counts as one", () => {
    expect(frameMode(thumb, true, null)).toEqual({ mode: "tile", tile: "bottles/tiles/a.webp" });
    expect(frameMode(thumb, null, null).mode).toBe("tile");
    expect(frameMode(thumb, false, null)).toEqual({ mode: "contain", tile: null });
  });
  it("a path with no thumbs folder has no tile", () => {
    expect(frameMode("bottles/a.png", true, null)).toEqual({ mode: "contain", tile: null });
  });
  it("falls back from a missing tile to the thumbnail, and from a missing thumbnail to the bottle shape", () => {
    expect(frameMode(thumb, true, "bottles/tiles/a.webp").mode).toBe("contain");
    expect(frameMode(thumb, false, thumb).mode).toBe("none");
    expect(frameMode(thumb, true, thumb).mode).toBe("tile");
  });
});
