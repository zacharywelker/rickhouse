import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let currentUser = "owner-1";
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: currentUser }) }));
const fetchRemoteImage = vi.fn();
vi.mock("@/lib/remote-image", () => ({ fetchRemoteImage: (...args: unknown[]) => fetchRemoteImage(...args) }));

let route: typeof import("../route");
let images: typeof import("@/lib/images");
let root: string;
let png: Buffer;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "rickhouse-stageroute-"));
  vi.stubEnv("UPLOAD_DIR", root);
  vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost:5432/unused");
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  route = await import("../route");
  images = await import("@/lib/images");
  png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#336699" } }).png().toBuffer();
});

beforeEach(() => {
  currentUser = "owner-1";
  fetchRemoteImage.mockReset();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const post = (body: unknown) =>
  route.POST(new NextRequest("http://localhost/api/photos/stage", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json" } }));
const get = (token: string) => route.GET(new NextRequest(`http://localhost/api/photos/stage?token=${token}`));

describe("the stage route", () => {
  it("checks a link once and serves the preview to the same account only", async () => {
    fetchRemoteImage.mockResolvedValue({ bytes: png, contentType: "image/png" });
    const answer = await (await post({ url: "https://example.com/a.png" })).json();
    expect(answer).toMatchObject({ ok: true });
    expect(fetchRemoteImage).toHaveBeenCalledTimes(1);
    expect(answer.previewUrl).toBe(`/api/photos/stage?token=${answer.token}`);

    const own = await get(answer.token);
    expect(own.status).toBe(200);
    expect(own.headers.get("content-type")).toBe("image/png");
    expect(own.headers.get("cache-control")).toBe("private, no-store");
    expect(own.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await own.arrayBuffer()).equals(png)).toBe(true);

    currentUser = "owner-2";
    expect((await get(answer.token)).status).toBe(404);
  });

  it("answers a warning, not an error page, for each way a link can fail", async () => {
    fetchRemoteImage.mockRejectedValue(new images.ImageError("x", "web-page"));
    expect(await (await post({ url: "https://example.com/page" })).json()).toEqual({ ok: false, warning: "The link is a web page, not a photo." });
    fetchRemoteImage.mockRejectedValue(new images.ImageError("x", "unreachable"));
    expect(await (await post({ url: "https://example.com/404" })).json()).toEqual({ ok: false, warning: "Could not download the link." });
    fetchRemoteImage.mockResolvedValue({ bytes: Buffer.from("<html/>"), contentType: "image/png" });
    expect(await (await post({ url: "https://example.com/fake.png" })).json()).toEqual({ ok: false, warning: "The file is not an image." });
  });

  it("says it is not a link for a body that is not one, and never fetches", async () => {
    expect(await (await post("this is not json")).json()).toEqual({ ok: false, warning: "That does not look like a link." });
    expect(await (await post({ url: 42 })).json()).toEqual({ ok: false, warning: "That does not look like a link." });
    expect(fetchRemoteImage).not.toHaveBeenCalled();
  });

  it("previews a type the browser cannot show (a TIFF) as a WebP, and keeps the original bytes for Save", async () => {
    const tiff = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#55aa22" } }).tiff().toBuffer();
    fetchRemoteImage.mockResolvedValue({ bytes: tiff, contentType: "image/tiff" });
    const answer = await (await post({ url: "https://example.com/a.tiff" })).json();
    expect(answer.ok).toBe(true);
    const preview = await get(answer.token);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-type")).toBe("image/webp");
    const shown = await sharp(Buffer.from(await preview.arrayBuffer())).metadata();
    expect(shown.format).toBe("webp");
    expect(shown.width).toBe(40);
    const staging = await import("@/lib/photo-staging");
    const kept = await staging.readStaged("owner-1", answer.token);
    expect(kept?.contentType).toBe("image/tiff");
    expect(kept?.bytes.equals(tiff)).toBe(true);
  });

  it("serves a type the browser can show unchanged", async () => {
    fetchRemoteImage.mockResolvedValue({ bytes: png, contentType: "image/png" });
    const answer = await (await post({ url: "https://example.com/a.png" })).json();
    const preview = await get(answer.token);
    expect(preview.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await preview.arrayBuffer()).equals(png)).toBe(true);
  });

  it("404s a preview for a token that was never issued", async () => {
    expect((await get("00000000-0000-0000-0000-000000000000")).status).toBe(404);
    expect((await get("../../etc/passwd")).status).toBe(404);
    expect((await get("")).status).toBe(404);
  });
});
