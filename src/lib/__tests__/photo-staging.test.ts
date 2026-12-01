import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// images.ts imports server-only, which refuses to load outside the server build.
vi.mock("server-only", () => ({}));

type Staging = typeof import("../photo-staging");
let staging: Staging;
let root: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "rickhouse-staging-"));
  vi.stubEnv("UPLOAD_DIR", root);
  vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost:5432/unused");
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  staging = await import("../photo-staging");
});

beforeEach(async () => {
  await staging.sweepStaged(0);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const bytes = Buffer.from("not really a png, staging does not look inside");

describe("staging a downloaded photo", () => {
  it("reads back what was staged, with its type", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    const read = await staging.readStaged("owner-1", token);
    expect(read?.bytes.equals(bytes)).toBe(true);
    expect(read?.contentType).toBe("image/png");
  });

  it("keeps each type it was given (a gif is not read back as a jpeg)", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/gif");
    expect((await staging.readStaged("owner-1", token))?.contentType).toBe("image/gif");
  });

  it("refuses a type it does not store", async () => {
    await expect(staging.stageBytes("owner-1", bytes, "text/html")).rejects.toThrow();
  });

  it("is invisible to another account", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    expect(await staging.readStaged("owner-2", token)).toBeNull();
    await staging.deleteStaged("owner-2", token);
    expect(await staging.readStaged("owner-1", token)).not.toBeNull();
  });

  it("refuses a token that is not one it issued (no path climbing)", async () => {
    for (const token of ["../../etc/passwd", "..", "a/b", "", "x".repeat(36), "%2e%2e%2f"]) {
      expect(await staging.readStaged("owner-1", token)).toBeNull();
      await expect(staging.deleteStaged("owner-1", token)).resolves.toBeUndefined();
    }
  });

  it("deletes once and tolerates a second delete (a double-clicked Save)", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    await staging.deleteStaged("owner-1", token);
    expect(await staging.readStaged("owner-1", token)).toBeNull();
    await expect(staging.deleteStaged("owner-1", token)).resolves.toBeUndefined();
  });

  it("sweeps what is older than the limit and keeps what is fresh", async () => {
    const fresh = await staging.stageBytes("owner-1", bytes, "image/png");
    const stale = await staging.stageBytes("owner-1", bytes, "image/png");
    const dir = path.join(root, "staging");
    const staleFile = (await readdir(dir)).find((name) => name.includes(stale))!;
    const old = new Date(Date.now() - staging.STAGING_MAX_AGE_MS - 60_000);
    await utimes(path.join(dir, staleFile), old, old);
    expect(await staging.sweepStaged()).toBe(1);
    expect(await staging.readStaged("owner-1", stale)).toBeNull();
    expect(await staging.readStaged("owner-1", fresh)).not.toBeNull();
    expect(await staging.sweepStaged(0)).toBe(1);
  });

  it("a sweep with no age takes a file whose time is a fraction of a millisecond ahead of now (file times have a fraction, Date.now() does not)", async () => {
    // A fast machine stages and sweeps inside one millisecond: the file's time is then 1000.7 while Date.now() says 1000.
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    const file = path.join(root, "staging", (await readdir(path.join(root, "staging"))).find((name) => name.includes(token))!);
    // Seconds as a number: a Date holds whole milliseconds, so it could not say 0.9 of one.
    const ahead = (Date.now() + 0.9) / 1000;
    await utimes(file, ahead, ahead);
    expect(await staging.sweepStaged(0)).toBe(1);
  });

  it("sweeping an empty or missing staging folder is a no-op", async () => {
    await staging.sweepStaged(0);
    await expect(staging.sweepStaged()).resolves.toBe(0);
  });
});

describe("claiming a staged photo (the one step a save is allowed to take)", () => {
  it("lets exactly one of several simultaneous claims have it", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    const claims = await Promise.all(Array.from({ length: 8 }, () => staging.claimStaged("owner-1", token)));
    expect(claims.filter((claim) => claim !== null)).toHaveLength(1);
    const won = claims.find((claim) => claim !== null)!;
    expect(won.bytes.equals(bytes)).toBe(true);
    expect(won.contentType).toBe("image/png");
  });

  it("hides a claimed photo from the preview and from a second claim, until it is done or released", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    const claim = (await staging.claimStaged("owner-1", token))!;
    expect(await staging.readStaged("owner-1", token)).toBeNull();
    expect(await staging.claimStaged("owner-1", token)).toBeNull();
    await staging.deleteStaged("owner-1", token);
    await claim.release();
    expect(await staging.readStaged("owner-1", token)).not.toBeNull();
  });

  it("is gone for good once it is done, and a second done is harmless", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    const claim = (await staging.claimStaged("owner-1", token))!;
    await claim.done();
    await expect(claim.done()).resolves.toBeUndefined();
    await expect(claim.release()).resolves.toBeUndefined();
    expect(await staging.readStaged("owner-1", token)).toBeNull();
    expect(await staging.claimStaged("owner-1", token)).toBeNull();
  });

  it("can be claimed again after a failed save released it", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    await (await staging.claimStaged("owner-1", token))!.release();
    const again = await staging.claimStaged("owner-1", token);
    expect(again?.bytes.equals(bytes)).toBe(true);
  });

  it("is not another account's to claim, and never touches a path outside the folder", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    expect(await staging.claimStaged("owner-2", token)).toBeNull();
    for (const bad of ["../../etc/passwd", "..", "", "a/b"]) expect(await staging.claimStaged("owner-1", bad)).toBeNull();
    expect(await staging.readStaged("owner-1", token)).not.toBeNull();
  });

  it("sweeps a claim that was never finished, once it is old", async () => {
    const token = await staging.stageBytes("owner-1", bytes, "image/png");
    await staging.claimStaged("owner-1", token);
    expect(await staging.sweepStaged(0)).toBe(1);
  });
});
