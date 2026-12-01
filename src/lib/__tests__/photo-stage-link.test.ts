import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Mod = typeof import("../photo-stage-link");
type Images = typeof import("../images");
type Staging = typeof import("../photo-staging");
let mod: Mod;
let images: Images;
let staging: Staging;
let root: string;
let png: Buffer;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "rickhouse-stagelink-"));
  vi.stubEnv("UPLOAD_DIR", root);
  vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost:5432/unused");
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  mod = await import("../photo-stage-link");
  images = await import("../images");
  staging = await import("../photo-staging");
  png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#cc3300" } }).png().toBuffer();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const serving = (bytes: Buffer, contentType: string) => async () => ({ bytes, contentType });
const failing = (message: string, kind: Parameters<typeof makeError>[1]) => async () => {
  throw makeError(message, kind);
};
// Built from the module under test's own class at call time.
function makeError(message: string, kind: string): Error {
  return new images.ImageError(message, kind as never);
}

describe("stageLink", () => {
  it("downloads once, checks it decodes, and keeps it for this account", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { bytes: png, contentType: "image/png" };
    };
    const token = await mod.stageLink("owner-1", "https://example.com/a.png", fetcher);
    expect(calls).toBe(1);
    const read = await staging.readStaged("owner-1", token);
    expect(read?.bytes.equals(png)).toBe(true);
    expect(await staging.readStaged("owner-2", token)).toBeNull();
  });

  it("refuses bytes that are not an image even when they claim to be", async () => {
    await expect(mod.stageLink("owner-1", "https://example.com/x.png", serving(Buffer.from("<html>nope</html>"), "image/png")))
      .rejects.toMatchObject({ kind: "not-an-image" });
  });

  it("refuses an image whose header is fine but whose pixels are cut short, which only a full decode notices", async () => {
    const truncated = png.subarray(0, Math.floor(png.length * 0.6));
    await expect(mod.stageLink("owner-1", "https://example.com/cut.png", serving(truncated, "image/png"))).rejects.toMatchObject({ kind: "not-an-image" });
    const jpeg = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#aa3300" } }).jpeg().toBuffer();
    await expect(mod.stageLink("owner-1", "https://example.com/cut.jpg", serving(jpeg.subarray(0, Math.floor(jpeg.length * 0.5)), "image/jpeg"))).rejects.toMatchObject({ kind: "not-an-image" });
  });

  it("refuses a type that is not stored (an SVG can carry script)", async () => {
    await expect(mod.stageLink("owner-1", "https://example.com/x.svg", serving(Buffer.from("<svg/>"), "image/svg+xml")))
      .rejects.toMatchObject({ kind: "not-an-image" });
  });

  it("passes the download's own failures through, with their kinds", async () => {
    await expect(mod.stageLink("owner-1", "nope", failing("x", "not-a-link"))).rejects.toMatchObject({ kind: "not-a-link" });
    await expect(mod.stageLink("owner-1", "https://e.com/p", failing("x", "web-page"))).rejects.toMatchObject({ kind: "web-page" });
  });

  it("refuses a link that is not a string of reasonable length before fetching it", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { bytes: png, contentType: "image/png" };
    };
    await expect(mod.stageLink("owner-1", "", fetcher)).rejects.toMatchObject({ kind: "not-a-link" });
    await expect(mod.stageLink("owner-1", "https://example.com/" + "a".repeat(3000), fetcher)).rejects.toMatchObject({ kind: "not-a-link" });
    expect(calls).toBe(0);
  });
});

describe("photoWarning", () => {
  it("says one of the four things the spec lists for each kind of failure", () => {
    const warn = (kind: string, message = "m") => mod.photoWarning(makeError(message, kind));
    expect(warn("not-a-link")).toBe("That does not look like a link.");
    expect(warn("unreachable")).toBe("Could not download the link.");
    expect(warn("web-page")).toBe("The link is a web page, not a photo.");
    expect(warn("not-an-image")).toBe("The file is not an image.");
  });

  it("keeps the size message, and says the download failed for anything it does not know", () => {
    expect(mod.photoWarning(makeError("Images have to be under 10MB.", "too-large"))).toBe("Images have to be under 10MB.");
    expect(mod.photoWarning(new Error("boom"))).toBe("Could not download the link.");
    expect(mod.photoWarning("not even an error")).toBe("Could not download the link.");
  });
});

describe("takeStaged", () => {
  it("hands over the staged photo as a claim: hidden from others until it is done or released", async () => {
    const token = await staging.stageBytes("owner-1", png, "image/png");
    const claim = await mod.takeStaged("owner-1", token);
    expect(claim.bytes.equals(png)).toBe(true);
    expect(claim.contentType).toBe("image/png");
    expect(await staging.readStaged("owner-1", token)).toBeNull();
    // A failed save gives it back, so it can be tried again.
    await claim.release();
    expect(await staging.readStaged("owner-1", token)).not.toBeNull();
    await (await mod.takeStaged("owner-1", token)).done();
    expect(await staging.readStaged("owner-1", token)).toBeNull();
  });

  it("lets only one of two overlapping saves have a token", async () => {
    const token = await staging.stageBytes("owner-1", png, "image/png");
    const results = await Promise.allSettled([mod.takeStaged("owner-1", token), mod.takeStaged("owner-1", token)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ message: "That photo is no longer available. Add it again." });
  });

  it("says the photo is no longer available for another account's, a used, or an unknown token", async () => {
    const token = await staging.stageBytes("owner-1", png, "image/png");
    await expect(mod.takeStaged("owner-2", token)).rejects.toMatchObject({ kind: "unreachable", message: "That photo is no longer available. Add it again." });
    await (await mod.takeStaged("owner-1", token)).done();
    await expect(mod.takeStaged("owner-1", token)).rejects.toMatchObject({ message: "That photo is no longer available. Add it again." });
    await expect(mod.takeStaged("owner-1", "nope")).rejects.toMatchObject({ message: "That photo is no longer available. Add it again." });
  });
});
