import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";
import { orderBottlePhotos, pickHero, type LabelPhotoItem, type LayoutRow, type OwnPhoto, type VintagePhoto } from "../photo-layout";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("the bottle photo layout and the card photo, against a real database", { timeout: 30_000 }, () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let n = 0;

  const mkLabel = () => fx.mkLabel(owner, cat.rum, `Layout ${(n += 1)}`);
  const own = async (bottle: number, name: string, opts: { primary?: boolean; sort?: number; cutout?: boolean | null; thumb?: string | null } = {}) =>
    (await m.sql<{ id: number }>(
      `INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_cutout, is_primary, sort_order) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      bottle, `bottles/${name}.jpg`, opts.thumb === undefined ? `bottles/thumbs/${name}.jpg` : opts.thumb, opts.cutout ?? null, opts.primary ?? false, opts.sort ?? 0,
    ))[0]!.id;
  const gallery = async (label: number, name: string, opts: { hero?: boolean; sort?: number; cutout?: boolean | null } = {}) =>
    (await m.sql<{ id: number }>(
      `INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_cutout, is_hero, sort_order) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      label, `bottles/${name}.jpg`, `bottles/thumbs/${name}.jpg`, opts.cutout ?? null, opts.hero ?? false, opts.sort ?? 0,
    ))[0]!.id;
  const vintage = async (label: number, bottle: number, name: string) => {
    const [r] = await m.sql<{ id: number }>(
      `INSERT INTO expression_releases (expression_id, name, photo_path, photo_thumb_path, photo_is_cutout) VALUES ($1, $2, $3, $4, true) RETURNING id`,
      label, `V ${name}`, `bottles/${name}.jpg`, `bottles/thumbs/${name}.jpg`,
    );
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, r!.id, bottle);
  };
  const place = (bottle: number, rows: Array<{ image?: number; label?: number; position: number; hidden?: boolean }>) =>
    Promise.all(rows.map((row) => m.sql(`INSERT INTO bottle_photo_layout (bottle_id, bottle_image_id, label_photo_id, position, hidden) VALUES ($1, $2, $3, $4, $5)`, bottle, row.image ?? null, row.label ?? null, row.position, row.hidden ?? false)));
  const card = async (bottle: number) => (await m.sql<{ thumb_path: string | null; thumb_is_cutout: boolean | null }>(`SELECT thumb_path, thumb_is_cutout FROM bottle_list WHERE id = $1`, bottle))[0]!;
  const thumb = (name: string) => `bottles/thumbs/${name}.jpg`;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("with no layout rows the card photo is today's: own primary, else other own, else the vintage's, else the label's hero", async () => {
    const label = await mkLabel();
    await gallery(label, "l-extra", { sort: 0 });
    await gallery(label, "l-hero", { hero: true, sort: 1, cutout: true });
    // The label's hero, with no own photo and no vintage.
    const plain = await fx.mkBottle(owner, label);
    expect(await card(plain)).toEqual({ thumb_path: thumb("l-hero"), thumb_is_cutout: true });
    // A vintage's photo beats the label's.
    const withVintage = await fx.mkBottle(owner, label);
    await vintage(label, withVintage, "v1");
    expect(await card(withVintage)).toEqual({ thumb_path: thumb("v1"), thumb_is_cutout: true });
    // Own photos beat both; the primary comes first even when another has a lower sort order.
    const withOwn = await fx.mkBottle(owner, label);
    await vintage(label, withOwn, "v2");
    await own(withOwn, "o-second", { sort: 0, cutout: false });
    await own(withOwn, "o-primary", { primary: true, sort: 5, cutout: null });
    expect(await card(withOwn)).toEqual({ thumb_path: thumb("o-primary"), thumb_is_cutout: null });
    // With no primary the lowest sort order wins.
    const noPrimary = await fx.mkBottle(owner, label);
    await own(noPrimary, "o-b", { sort: 3 });
    await own(noPrimary, "o-a", { sort: 1 });
    expect((await card(noPrimary)).thumb_path).toBe(thumb("o-a"));
    // A label with no photo at all.
    const bare = await fx.mkBottle(owner, await mkLabel());
    expect(await card(bare)).toEqual({ thumb_path: null, thumb_is_cutout: null });
  });

  it("an own photo with no thumbnail is skipped and the next candidate is used", async () => {
    const label = await mkLabel();
    await gallery(label, "l-only", { hero: true });
    const bottle = await fx.mkBottle(owner, label);
    await own(bottle, "o-nothumb", { primary: true, thumb: null });
    expect((await card(bottle)).thumb_path).toBe(thumb("l-only"));
  });

  it("a layout puts a label photo first and the card follows; position decides among own photos too", async () => {
    const label = await mkLabel();
    const hero = await gallery(label, "l-a", { hero: true });
    const other = await gallery(label, "l-b", { sort: 1 });
    const bottle = await fx.mkBottle(owner, label);
    const first = await own(bottle, "o-1", { primary: true });
    const second = await own(bottle, "o-2", { sort: 1 });
    await place(bottle, [{ label: other, position: 0 }, { image: second, position: 1 }, { image: first, position: 2 }, { label: hero, position: 3 }]);
    expect((await card(bottle)).thumb_path).toBe(thumb("l-b"));
    await m.sql(`DELETE FROM bottle_photo_layout WHERE bottle_id = $1 AND label_photo_id = $2`, bottle, other);
    expect((await card(bottle)).thumb_path).toBe(thumb("o-2"));
  });

  it("hiding the first label photo moves the card to the next, and hiding all leaves none", async () => {
    const label = await mkLabel();
    const hero = await gallery(label, "l-h", { hero: true });
    const next = await gallery(label, "l-n", { sort: 1 });
    const bottle = await fx.mkBottle(owner, label);
    await place(bottle, [{ label: hero, position: 0, hidden: true }, { label: next, position: 1 }]);
    expect((await card(bottle)).thumb_path).toBe(thumb("l-n"));
    await m.sql(`UPDATE bottle_photo_layout SET hidden = true WHERE bottle_id = $1`, bottle);
    expect(await card(bottle)).toEqual({ thumb_path: null, thumb_is_cutout: null });
    await m.sql(`UPDATE bottle_photo_layout SET hidden = false WHERE bottle_id = $1 AND label_photo_id = $2`, bottle, hero);
    expect((await card(bottle)).thumb_path).toBe(thumb("l-h"));
  });

  it("a label photo added after a layout exists comes after the placed ones", async () => {
    const label = await mkLabel();
    const placed = await gallery(label, "l-placed", { sort: 5 });
    const bottle = await fx.mkBottle(owner, label);
    await place(bottle, [{ label: placed, position: 0 }]);
    await gallery(label, "l-late", { hero: true, sort: 0 }); // the label's own hero, but unplaced for this bottle
    expect((await card(bottle)).thumb_path).toBe(thumb("l-placed"));
  });

  it("the table refuses a row with both photos, neither, a hidden own photo, or a repeated photo", async () => {
    const label = await mkLabel();
    const photo = await gallery(label, "l-c");
    const bottle = await fx.mkBottle(owner, label);
    const image = await own(bottle, "o-c");
    const insert = (image_: number | null, label_: number | null, hidden = false) =>
      m.sql(`INSERT INTO bottle_photo_layout (bottle_id, bottle_image_id, label_photo_id, position, hidden) VALUES ($1, $2, $3, 0, $4)`, bottle, image_, label_, hidden);
    await expect(insert(image, photo)).rejects.toThrow();
    await expect(insert(null, null)).rejects.toThrow();
    await expect(insert(image, null, true)).rejects.toThrow();
    await insert(image, null);
    await expect(insert(image, null)).rejects.toThrow();
    await insert(null, photo);
    await expect(insert(null, photo)).rejects.toThrow();
  });

  it("deleting a bottle photo, a label photo or the bottle deletes its layout rows", async () => {
    const label = await mkLabel();
    const photo = await gallery(label, "l-d");
    const bottle = await fx.mkBottle(owner, label);
    const image = await own(bottle, "o-d");
    await place(bottle, [{ image, position: 0 }, { label: photo, position: 1 }]);
    const rows = () => m.sql(`SELECT 1 FROM bottle_photo_layout WHERE bottle_id = $1`, bottle);
    await m.sql(`DELETE FROM bottle_images WHERE id = $1`, image);
    expect(await rows()).toHaveLength(1);
    await m.sql(`DELETE FROM expression_photos WHERE id = $1`, photo);
    expect(await rows()).toHaveLength(0);
    const other = await gallery(label, "l-e");
    await place(bottle, [{ label: other, position: 0 }]);
    await m.sql(`DELETE FROM bottles WHERE id = $1`, bottle);
    expect(await m.sql(`SELECT 1 FROM bottle_photo_layout WHERE bottle_id = $1`, bottle)).toHaveLength(0);
  });

  it("the card photo equals pickHero of orderBottlePhotos for 120 random layouts, with and without a vintage photo", { timeout: 120_000 }, async () => {
    // A small seeded generator, so a failure repeats.
    let seed = 20261202;
    const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const pick = (max: number) => Math.floor(random() * max);
    for (let round = 0; round < 120; round++) {
      const label = await mkLabel();
      const bottle = await fx.mkBottle(owner, label);
      const hasVintage = random() < 0.4;
      if (hasVintage) await vintage(label, bottle, `r${round}-v`);
      const vintagePhoto: VintagePhoto | null = hasVintage ? { filePath: `bottles/r${round}-v.jpg`, thumbPath: thumb(`r${round}-v`), isCutout: true } : null;
      const ownRows: OwnPhoto[] = [];
      const labelRows: LabelPhotoItem[] = [];
      const primaryAt = random() < 0.5 ? pick(3) : -1;
      const ownCount = pick(3);
      for (let i = 0; i < ownCount; i++) {
        const id = await own(bottle, `r${round}-o${i}`, { primary: i === primaryAt, sort: pick(4) });
        ownRows.push({ id, filePath: `bottles/r${round}-o${i}.jpg`, thumbPath: thumb(`r${round}-o${i}`), isCutout: null, isPrimary: i === primaryAt, sortOrder: 0, caption: null, photoKind: "life" });
      }
      const heroAt = random() < 0.7 ? 0 : -1;
      const labelCount = 1 + pick(4);
      for (let i = 0; i < labelCount; i++) {
        const id = await gallery(label, `r${round}-l${i}`, { hero: i === heroAt, sort: pick(4) });
        labelRows.push({ id, filePath: `bottles/r${round}-l${i}.jpg`, thumbPath: thumb(`r${round}-l${i}`), isCutout: null, isHero: i === heroAt, sortOrder: 0, caption: null });
      }
      // The TypeScript side reads the same rows back, so sort orders are the stored ones.
      const stored = {
        own: await m.sql<{ id: number; sort_order: number }>(`SELECT id, sort_order FROM bottle_images WHERE bottle_id = $1`, bottle),
        label: await m.sql<{ id: number; sort_order: number }>(`SELECT id, sort_order FROM expression_photos WHERE expression_id = $1`, label),
      };
      for (const row of ownRows) row.sortOrder = stored.own.find((r) => r.id === row.id)!.sort_order;
      for (const row of labelRows) row.sortOrder = stored.label.find((r) => r.id === row.id)!.sort_order;
      // A random layout: some photos placed (distinct positions), label ones sometimes hidden.
      const layout: LayoutRow[] = [];
      const positions = [...Array(8).keys()].sort(() => random() - 0.5);
      for (const row of ownRows) if (random() < 0.3) layout.push({ ref: { kind: "own", id: row.id }, position: positions.pop()!, hidden: false });
      for (const row of labelRows) if (random() < 0.3) layout.push({ ref: { kind: "label", id: row.id }, position: positions.pop()!, hidden: random() < 0.4 });
      for (const row of layout) {
        await m.sql(`INSERT INTO bottle_photo_layout (bottle_id, bottle_image_id, label_photo_id, position, hidden) VALUES ($1, $2, $3, $4, $5)`, bottle, row.ref.kind === "own" ? row.ref.id : null, row.ref.kind === "label" ? row.ref.id : null, row.position, row.hidden);
      }
      const { shown } = orderBottlePhotos(ownRows, labelRows, layout);
      const hero = pickHero(shown, layout, vintagePhoto);
      const expected = hero === null ? null : hero.kind === "photo" ? hero.photo.thumbPath : hero.vintage.thumbPath ?? hero.vintage.filePath;
      expect((await card(bottle)).thumb_path, `round ${round}`).toBe(expected);
    }
  });

  it("bottle_list still has every column the readers use", async () => {
    const columns = (await m.sql<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'bottle_list' ORDER BY ordinal_position`)).map((c) => c.column_name);
    expect(columns.slice(0, 3)).toEqual(["id", "status", "is_open"]);
    expect(columns.slice(-4)).toEqual(["age_days", "release_id", "release_name", "thumb_is_cutout"]);
    expect(columns).toContain("thumb_path");
    expect(columns).toHaveLength(44);
  });
});
