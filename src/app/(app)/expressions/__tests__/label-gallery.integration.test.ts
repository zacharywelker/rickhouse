import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }), getCurrentUser: async () => ({ id: session.id }) }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. Writes real files to a temp uploads folder. */
describe.skipIf(!url)("label photo routes and actions against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let stranger: number;
  let uploads: string;
  let actions: typeof import("../photo-actions");
  let housekeeping: typeof import("@/app/(app)/housekeeping/photo-actions");
  let photos: typeof import("@/lib/expressions/label-photos");
  let photoRoute: typeof import("@/app/api/expressions/[id]/photo/route");
  let imagesRoute: typeof import("@/app/api/images/[...path]/route");
  let bottleImagesRoute: typeof import("@/app/api/bottles/[id]/images/route");
  let n = 0;

  const jpeg = async () => {
    n += 1;
    // Distinct pixels each time, so two photos are never the same bytes.
    return sharp({ create: { width: 700, height: 700, channels: 3, background: { r: n % 256, g: (n * 7) % 256, b: 90 } } }).jpeg().toBuffer();
  };
  const mkLabel = (user = owner) => fx.mkLabel(user, cat.rum, `Gallery route ${(n += 1)}`);
  const post = async (label: number, fields: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("photo", new File([new Uint8Array(await jpeg())], "p.jpg", { type: "image/jpeg" }));
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    const response = await photoRoute.POST(new NextRequest(`http://localhost/api/expressions/${label}/photo`, { method: "POST", body: form }), { params: Promise.resolve({ id: String(label) }) });
    return { status: response.status, body: (await response.json()) as { ok: boolean; photoId?: number; photoThumb?: string } };
  };
  const files = () => readdirSync(uploads, { recursive: true }).length;
  const onDisk = (relative: string) => existsSync(join(uploads, relative));
  const gallery = (label: number, user = owner) => photos.listLabelPhotos(label, user);

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), "rickhouse-gallery-"));
    process.env.UPLOAD_DIR = uploads;
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    session.id = owner;
    actions = await import("../photo-actions");
    housekeeping = await import("@/app/(app)/housekeeping/photo-actions");
    photos = await import("@/lib/expressions/label-photos");
    photoRoute = await import("@/app/api/expressions/[id]/photo/route");
    imagesRoute = await import("@/app/api/images/[...path]/route");
    bottleImagesRoute = await import("@/app/api/bottles/[id]/images/route");
  }, 60_000);
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it("the label photo route adds a second photo and keeps the first; the newest is the hero unless hero=0", async () => {
    const label = await mkLabel();
    const first = await post(label);
    const second = await post(label);
    expect(first.body.ok && second.body.ok).toBe(true);
    let list = await gallery(label);
    expect(list).toHaveLength(2);
    expect(list[0]!.id).toBe(second.body.photoId);
    expect(onDisk(list[1]!.filePath)).toBe(true);
    const third = await post(label, { hero: "0" });
    list = await gallery(label);
    expect(list).toHaveLength(3);
    expect(list[0]!.id).toBe(second.body.photoId);
    expect(list.find((photo) => photo.id === third.body.photoId)?.isHero).toBe(false);
  });

  it("hero=0 on a label with no photo still gives it a hero", async () => {
    const label = await mkLabel();
    await post(label, { hero: "0" });
    expect((await gallery(label))[0]).toMatchObject({ isHero: true });
  });

  it("a stranger's label id stores nothing", async () => {
    const label = await mkLabel(stranger);
    const before = files();
    const result = await post(label);
    expect(result.status).toBe(404);
    expect(files()).toBe(before);
    expect(await gallery(label, stranger)).toHaveLength(0);
  });

  it("removeLabelPhotoAction without an id removes the hero and its file, and the next photo takes over", async () => {
    const label = await mkLabel();
    await post(label);
    await post(label);
    const [hero, other] = await gallery(label);
    expect(await actions.removeLabelPhotoAction(label)).toMatchObject({ ok: true });
    expect(onDisk(hero!.filePath)).toBe(false);
    expect(onDisk(other!.filePath)).toBe(true);
    const [now] = await gallery(label);
    expect(now).toMatchObject({ id: other!.id, isHero: true });
    expect((await m.sql<{ photo_path: string }>(`SELECT photo_path FROM expressions WHERE id = $1`, label))[0]!.photo_path).toBe(other!.filePath);
  });

  it("removeLabelPhotoAction with an id removes that photo only", async () => {
    const label = await mkLabel();
    await post(label);
    await post(label);
    const [hero, other] = await gallery(label);
    await actions.removeLabelPhotoAction(label, other!.id);
    expect((await gallery(label)).map((photo) => photo.id)).toEqual([hero!.id]);
    expect(onDisk(other!.filePath)).toBe(false);
    expect(onDisk(hero!.filePath)).toBe(true);
  });

  it("setLabelHeroAction changes the hero for the owner and says gone for a stranger's call", async () => {
    const label = await mkLabel();
    await post(label);
    await post(label);
    const [, other] = await gallery(label);
    session.id = stranger;
    expect(await actions.setLabelHeroAction(label, other!.id)).toMatchObject({ ok: false });
    session.id = owner;
    expect(await actions.setLabelHeroAction(label, other!.id)).toMatchObject({ ok: true });
    expect((await gallery(label))[0]!.id).toBe(other!.id);
  });

  it("setLabelPhotoFromBottleImageAction adds a copy as the hero and keeps the old hero in the gallery", async () => {
    const label = await mkLabel();
    await post(label);
    const [old] = await gallery(label);
    const bottle = await fx.mkBottle(owner, label);
    const { storeBottleImageBytes } = await import("@/lib/images");
    const stored = await storeBottleImageBytes(await jpeg(), "image/jpeg");
    const [image] = await m.sql<{ id: number }>(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path) VALUES ($1, $2, $3) RETURNING id`, bottle, stored.filePath, stored.thumbPath);
    expect(await actions.setLabelPhotoFromBottleImageAction(image!.id)).toMatchObject({ ok: true });
    const list = await gallery(label);
    expect(list).toHaveLength(2);
    expect(list[0]!.id).not.toBe(old!.id);
    expect(list[0]!.filePath).not.toBe(stored.filePath);
    expect(list[1]!.id).toBe(old!.id);
    expect(onDisk(old!.filePath)).toBe(true);
  });

  it("undoPhotoAction removes the photo whose thumb matches, wherever it sits, and leaves a different one alone", async () => {
    const label = await mkLabel();
    const saved = await post(label);
    await post(label); // now the hero; the saved one sits second
    const list = await gallery(label);
    const savedPhoto = list.find((photo) => photo.id === saved.body.photoId)!;
    expect(await housekeeping.undoPhotoAction({ kind: "label", expressionId: label }, "bottles/thumbs/no-such.jpg")).toMatchObject({ ok: false });
    expect(await gallery(label)).toHaveLength(2);
    expect(await housekeeping.undoPhotoAction({ kind: "label", expressionId: label }, savedPhoto.thumbPath!)).toMatchObject({ ok: true });
    expect((await gallery(label)).map((photo) => photo.id)).not.toContain(savedPhoto.id);
    expect(await gallery(label)).toHaveLength(1);
  });

  it("the bottle images route answers with the ids of the photos it stored, in the order they were sent", async () => {
    const label = await mkLabel();
    const bottle = await fx.mkBottle(owner, label);
    const form = new FormData();
    for (let i = 0; i < 3; i++) form.append("images", new File([new Uint8Array(await jpeg())], `p${i}.jpg`, { type: "image/jpeg" }));
    form.set("bottleOnly", "1");
    const response = await bottleImagesRoute.POST(new NextRequest(`http://localhost/api/bottles/${bottle}/images`, { method: "POST", body: form }), { params: Promise.resolve({ id: String(bottle) }) });
    const body = (await response.json()) as { ok: boolean; imageIds: number[] };
    expect(body.ok).toBe(true);
    const rows = await m.sql<{ id: number; sort_order: number }>(`SELECT id, sort_order FROM bottle_images WHERE bottle_id = $1 ORDER BY sort_order, id`, bottle);
    expect(body.imageIds).toHaveLength(3);
    expect(body.imageIds).toEqual(rows.map((row) => row.id));
    // bottleOnly: the label took none of them.
    expect(await gallery(label)).toHaveLength(0);
  });

  it.each([
    ["a file that is not an image", "image/jpeg"],
    ["a file of a type the app does not take", "text/plain"],
  ])("when a later photo fails (%s) the route still reports the ids of the ones it stored", async (_what, type) => {
    const label = await mkLabel();
    const bottle = await fx.mkBottle(owner, label);
    const form = new FormData();
    form.append("images", new File([new Uint8Array(await jpeg())], "good.jpg", { type: "image/jpeg" }));
    form.append("images", new File([new TextEncoder().encode("this is not an image")], "bad.txt", { type }));
    form.set("bottleOnly", "1");
    const response = await bottleImagesRoute.POST(new NextRequest(`http://localhost/api/bottles/${bottle}/images`, { method: "POST", body: form }), { params: Promise.resolve({ id: String(bottle) }) });
    const body = (await response.json()) as { ok: boolean; imageIds?: number[] };
    expect(body.ok).toBe(false);
    const rows = await m.sql<{ id: number }>(`SELECT id FROM bottle_images WHERE bottle_id = $1`, bottle);
    expect(rows).toHaveLength(1);
    expect(body.imageIds).toEqual([rows[0]!.id]);
  });

  it("serves a non-hero gallery photo to its owner and not to anyone else", async () => {
    const label = await mkLabel();
    await post(label);
    await post(label);
    const [, other] = await gallery(label);
    const call = (path: string) => imagesRoute.GET(new Request(`http://localhost/api/images/${path}`), { params: Promise.resolve({ path: path.split("/") }) });
    expect((await call(other!.filePath)).status).toBe(200);
    expect((await call(other!.thumbPath!)).status).toBe(200);
    session.id = stranger;
    expect((await call(other!.filePath)).status).toBe(404);
    session.id = owner;
  });
});
