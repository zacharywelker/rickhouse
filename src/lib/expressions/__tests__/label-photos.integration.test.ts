import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("the label gallery against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let stranger: number;
  let photos: typeof import("../label-photos");
  let n = 0;
  const stored = () => {
    n += 1;
    return { filePath: `bottles/gallery-${n}.jpg`, thumbPath: `bottles/thumbs/gallery-${n}.jpg`, isCutout: false };
  };
  const mkLabel = (user = owner) => fx.mkLabel(user, cat.rum, `Gallery ${(n += 1)}`);
  const pointer = async (label: number) =>
    (await m.sql<{ photo_path: string | null; photo_thumb_path: string | null; photo_is_cutout: boolean | null }>(`SELECT photo_path, photo_thumb_path, photo_is_cutout FROM expressions WHERE id = $1`, label))[0]!;
  const heroes = async (label: number) => m.sql<{ file_path: string }>(`SELECT file_path FROM expression_photos WHERE expression_id = $1 AND is_hero`, label);

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    photos = await import("../label-photos");
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("adds the first photo as hero and points the label at it", async () => {
    const label = await mkLabel();
    const file = stored();
    const added = await photos.addLabelPhoto(owner, label, file);
    expect(added).toMatchObject({ isHero: true, filePath: file.filePath, sortOrder: 0 });
    expect(await pointer(label)).toMatchObject({ photo_path: file.filePath, photo_thumb_path: file.thumbPath, photo_is_cutout: false });
  });

  it("a second photo is not hero, and hero:true moves the hero and the pointer", async () => {
    const label = await mkLabel();
    const first = stored();
    const second = stored();
    const third = stored();
    await photos.addLabelPhoto(owner, label, first);
    const added = await photos.addLabelPhoto(owner, label, second);
    expect(added).toMatchObject({ isHero: false, sortOrder: 1 });
    expect((await pointer(label)).photo_path).toBe(first.filePath);
    await photos.addLabelPhoto(owner, label, third, { hero: true });
    expect((await heroes(label)).map((row) => row.file_path)).toEqual([third.filePath]);
    expect((await pointer(label)).photo_path).toBe(third.filePath);
    expect((await photos.listLabelPhotos(label, owner)).map((photo) => photo.filePath)).toEqual([third.filePath, first.filePath, second.filePath]);
  });

  it("setLabelHero moves the hero and the pointer, and leaves a stranger's photo alone", async () => {
    const label = await mkLabel();
    await photos.addLabelPhoto(owner, label, stored());
    const second = (await photos.addLabelPhoto(owner, label, stored()))!;
    expect(await photos.setLabelHero(stranger, label, second.id)).toBe(false);
    expect((await pointer(label)).photo_path).not.toBe(second.filePath);
    expect(await photos.setLabelHero(owner, label, second.id)).toBe(true);
    expect((await pointer(label)).photo_path).toBe(second.filePath);
    expect(await heroes(label)).toHaveLength(1);
  });

  it("removing the hero promotes the next photo and moves the pointer", async () => {
    const label = await mkLabel();
    const first = (await photos.addLabelPhoto(owner, label, stored()))!;
    const second = (await photos.addLabelPhoto(owner, label, stored()))!;
    const result = await photos.removeLabelPhoto(owner, label, first.id);
    expect(result).toEqual({ removed: true, orphan: { filePath: first.filePath, thumbPath: first.thumbPath } });
    expect((await heroes(label)).map((row) => row.file_path)).toEqual([second.filePath]);
    expect((await pointer(label)).photo_path).toBe(second.filePath);
  });

  it("removing the last photo clears the pointer", async () => {
    const label = await mkLabel();
    const only = (await photos.addLabelPhoto(owner, label, stored()))!;
    await photos.removeLabelPhoto(owner, label, only.id);
    expect(await pointer(label)).toEqual({ photo_path: null, photo_thumb_path: null, photo_is_cutout: null });
  });

  it("removing a photo whose file another row still names returns no orphan", async () => {
    const label = await mkLabel();
    const file = stored();
    const a = (await photos.addLabelPhoto(owner, label, file))!;
    const b = (await photos.addLabelPhoto(owner, label, file))!;
    expect((await photos.removeLabelPhoto(owner, label, a.id))?.orphan).toBeNull();
    expect((await photos.removeLabelPhoto(owner, label, b.id))?.orphan).toEqual({ filePath: file.filePath, thumbPath: file.thumbPath });
  });

  it("a file a bottle photo still names is not an orphan", async () => {
    const label = await mkLabel();
    const file = stored();
    const bottle = await fx.mkBottle(owner, label);
    await m.sql(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path) VALUES ($1, $2, $3)`, bottle, file.filePath, file.thumbPath);
    const added = (await photos.addLabelPhoto(owner, label, file))!;
    expect((await photos.removeLabelPhoto(owner, label, added.id))?.orphan).toBeNull();
  });

  it("another owner's label is not found by any function", async () => {
    const label = await mkLabel();
    const added = (await photos.addLabelPhoto(owner, label, stored()))!;
    expect(await photos.addLabelPhoto(stranger, label, stored())).toBeNull();
    expect(await photos.listLabelPhotos(label, stranger)).toEqual([]);
    expect(await photos.removeLabelPhoto(stranger, label, added.id)).toBeNull();
    expect(await photos.listLabelPhotos(label, owner)).toHaveLength(1);
  });

  it("a photo id from another label is not found", async () => {
    const a = await mkLabel();
    const b = await mkLabel();
    const onB = (await photos.addLabelPhoto(owner, b, stored()))!;
    expect(await photos.removeLabelPhoto(owner, a, onB.id)).toBeNull();
    expect(await photos.setLabelHero(owner, a, onB.id)).toBe(false);
    expect(await photos.listLabelPhotos(b, owner)).toHaveLength(1);
  });

  it("two concurrent adds to an empty label leave exactly one hero", async () => {
    const label = await mkLabel();
    const results = await Promise.all([photos.addLabelPhoto(owner, label, stored()), photos.addLabelPhoto(owner, label, stored())]);
    expect(results.every((row) => row !== null)).toBe(true);
    expect(await heroes(label)).toHaveLength(1);
    expect(await photos.listLabelPhotos(label, owner)).toHaveLength(2);
    expect((await pointer(label)).photo_path).toBe((await heroes(label))[0]!.file_path);
  });

  it("the migration backfills a label's photo as its hero, once", async () => {
    const label = await mkLabel();
    const file = stored();
    await m.sql(`UPDATE expressions SET photo_path = $2, photo_thumb_path = $3, photo_is_cutout = true WHERE id = $1`, label, file.filePath, file.thumbPath);
    const sql = readFileSync("drizzle/0060_label_gallery.sql", "utf8");
    const backfill = /INSERT INTO expression_photos[\s\S]*?;/.exec(sql)![0];
    await m.sql(backfill);
    await m.sql(backfill);
    const rows = await m.sql<{ file_path: string; thumb_path: string; is_cutout: boolean; is_hero: boolean; sort_order: number }>(
      `SELECT file_path, thumb_path, is_cutout, is_hero, sort_order FROM expression_photos WHERE expression_id = $1`,
      label,
    );
    expect(rows).toEqual([{ file_path: file.filePath, thumb_path: file.thumbPath, is_cutout: true, is_hero: true, sort_order: 0 }]);
  });
});
