import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0, failRemoveLabel: false, failDeleteImage: false, failDeleteAfter: false }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/expressions/label-photos", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/expressions/label-photos")>();
  return { ...actual, removeLabelPhoto: (...args: Parameters<typeof actual.removeLabelPhoto>) => (session.failRemoveLabel ? Promise.resolve(null) : actual.removeLabelPhoto(...args)) };
});
vi.mock("@/app/(app)/bottles/actions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/(app)/bottles/actions")>();
  return { ...actual, deleteBottleImageAction: (imageId: number) => (session.failDeleteImage ? Promise.resolve({ ok: false as const, error: "boom" }) : session.failDeleteAfter ? actual.deleteBottleImageAction(imageId).then(() => ({ ok: false as const, error: "boom after the delete" })) : actual.deleteBottleImageAction(imageId)) };
});
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }), getCurrentUser: async () => ({ id: session.id }) }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. Writes real files to a temp uploads folder. */
describe.skipIf(!url)("moving photos between a label and a bottle, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let stranger: number;
  let uploads: string;
  let actions: typeof import("../photo-actions");
  let photos: typeof import("@/lib/expressions/label-photos");
  let images: typeof import("@/lib/images");
  let n = 0;

  const jpeg = () => sharp({ create: { width: 700, height: 700, channels: 3, background: { r: (n += 1) % 256, g: (n * 7) % 256, b: 90 } } }).jpeg().toBuffer();
  const onDisk = (relative: string) => existsSync(join(uploads, relative));
  /** A label with one stored gallery photo, and a bottle of it. */
  async function setup(user = owner) {
    const label = await fx.mkLabel(user, cat.rum, `Move ${(n += 1)}`);
    const bottle = await fx.mkBottle(user, label);
    const stored = await images.storeBottleImageBytes(await jpeg(), "image/jpeg");
    const added = await photos.addLabelPhoto(user, label, stored);
    return { label, bottle, photo: added!, stored };
  }
  const bottleImages = (bottle: number) => m.sql<{ id: number; file_path: string; is_primary: boolean }>(`SELECT id, file_path, is_primary FROM bottle_images WHERE bottle_id = $1 ORDER BY id`, bottle);

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), "rickhouse-move-"));
    process.env.UPLOAD_DIR = uploads;
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    session.id = owner;
    actions = await import("../photo-actions");
    photos = await import("@/lib/expressions/label-photos");
    images = await import("@/lib/images");
  }, 60_000);
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it("a label photo moved to the bottle is gone from the label and a bottle image exists; the old file is kept while anything names it", async () => {
    const { label, bottle, photo } = await setup();
    // Something else (another bottle's image) names the label photo's file, so it must stay on disk.
    const other = await fx.mkBottle(owner, label);
    await m.sql(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path) VALUES ($1, $2, $3)`, other, photo.filePath, photo.thumbPath);

    const result = await actions.moveLabelPhotoToBottleAction(bottle, photo.id);
    expect(result).toMatchObject({ ok: true });
    expect(await photos.listLabelPhotos(label, owner)).toHaveLength(0);
    const own = await bottleImages(bottle);
    expect(own).toHaveLength(1);
    expect(result.ok && result.imageId).toBe(own[0]!.id);
    expect(own[0]!.file_path).not.toBe(photo.filePath);
    expect(onDisk(own[0]!.file_path)).toBe(true);
    expect(onDisk(photo.filePath)).toBe(true);
  });

  it("with nothing else naming the label photo's file, the move removes the old file", async () => {
    const { bottle, photo } = await setup();
    expect(await actions.moveLabelPhotoToBottleAction(bottle, photo.id)).toMatchObject({ ok: true });
    expect(onDisk(photo.filePath)).toBe(false);
  });

  it("a stranger's bottle, or a photo of another label, moves nothing", async () => {
    const mine = await setup();
    const theirs = await setup(stranger);
    expect(await actions.moveLabelPhotoToBottleAction(theirs.bottle, theirs.photo.id)).toMatchObject({ ok: false });
    expect(await actions.moveLabelPhotoToBottleAction(mine.bottle, theirs.photo.id)).toMatchObject({ ok: false });
    expect(await photos.listLabelPhotos(mine.label, owner)).toHaveLength(1);
    expect(await bottleImages(mine.bottle)).toHaveLength(0);
  });

  it("a bottle photo moved to the label (hero false, removed from the bottle) keeps the label's hero and leaves the bottle", async () => {
    const { label, bottle, photo } = await setup();
    const stored = await images.storeBottleImageBytes(await jpeg(), "image/jpeg");
    const [image] = await m.sql<{ id: number }>(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES ($1, $2, $3, true) RETURNING id`, bottle, stored.filePath, stored.thumbPath);
    expect(await actions.setLabelPhotoFromBottleImageAction(image!.id, { hero: false, removeFromBottle: true })).toMatchObject({ ok: true });
    const list = await photos.listLabelPhotos(label, owner);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: photo.id, isHero: true });
    expect(await bottleImages(bottle)).toHaveLength(0);
  });

  it("a label photo removal that fails after the copy leaves exactly one photo, on the label, and answers not ok", async () => {
    const { label, bottle, photo } = await setup();
    session.failRemoveLabel = true;
    try {
      expect(await actions.moveLabelPhotoToBottleAction(bottle, photo.id)).toMatchObject({ ok: false });
    } finally {
      session.failRemoveLabel = false;
    }
    expect((await photos.listLabelPhotos(label, owner)).map((p) => p.id)).toEqual([photo.id]);
    expect(await bottleImages(bottle)).toHaveLength(0);
    expect(onDisk(photo.filePath)).toBe(true);
  });

  it("moving the hero of a two-photo label to the bottle leaves the other photo as the hero", async () => {
    const { label, bottle, photo } = await setup();
    const second = await photos.addLabelPhoto(owner, label, await images.storeBottleImageBytes(await jpeg(), "image/jpeg"), { hero: true });
    expect(second!.isHero).toBe(true);
    expect(await actions.moveLabelPhotoToBottleAction(bottle, second!.id)).toMatchObject({ ok: true });
    const list = await photos.listLabelPhotos(label, owner);
    expect(list).toEqual([expect.objectContaining({ id: photo.id, isHero: true })]);
    expect((await m.sql<{ photo_path: string }>(`SELECT photo_path FROM expressions WHERE id = $1`, label))[0]!.photo_path).toBe(photo.filePath);
  });

  it("a bottle image whose delete fails after the label copy leaves exactly one photo, on the bottle", async () => {
    const { label, bottle, photo } = await setup();
    const stored = await images.storeBottleImageBytes(await jpeg(), "image/jpeg");
    const [image] = await m.sql<{ id: number }>(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES ($1, $2, $3, true) RETURNING id`, bottle, stored.filePath, stored.thumbPath);
    session.failDeleteImage = true;
    try {
      expect(await actions.setLabelPhotoFromBottleImageAction(image!.id, { hero: false, removeFromBottle: true })).toMatchObject({ ok: false });
    } finally {
      session.failDeleteImage = false;
    }
    expect((await photos.listLabelPhotos(label, owner)).map((p) => p.id)).toEqual([photo.id]);
    expect(await bottleImages(bottle)).toHaveLength(1);
    expect(onDisk(stored.filePath)).toBe(true);
  });

  it("a bottle image delete that fails after the row is gone keeps the label copy: one photo, on the label", async () => {
    const { label, bottle, photo } = await setup();
    const stored = await images.storeBottleImageBytes(await jpeg(), "image/jpeg");
    const [image] = await m.sql<{ id: number }>(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES ($1, $2, $3, true) RETURNING id`, bottle, stored.filePath, stored.thumbPath);
    session.failDeleteAfter = true;
    try {
      expect(await actions.setLabelPhotoFromBottleImageAction(image!.id, { hero: false, removeFromBottle: true })).toMatchObject({ ok: true });
    } finally {
      session.failDeleteAfter = false;
    }
    expect(await photos.listLabelPhotos(label, owner)).toHaveLength(2);
    expect(await bottleImages(bottle)).toHaveLength(0);
    expect(photo.id).toBeGreaterThan(0);
  });
});
