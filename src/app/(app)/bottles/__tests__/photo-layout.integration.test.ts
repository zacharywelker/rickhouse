import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }) }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("saving and reading a bottle's photo layout, against a real database", { timeout: 30_000 }, () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let stranger: number;
  let uploads: string;
  let store: typeof import("@/lib/bottles/photo-layout-store");
  let save: typeof import("../photo-layout-actions").saveBottlePhotoLayoutAction;
  let deleteImage: typeof import("../actions").deleteBottleImageAction;
  let removeReleasePhoto: typeof import("@/app/(app)/expressions/release-actions").removeReleasePhotoAction;
  let mergeLabels: typeof import("@/lib/expressions/merge").mergeLabels;
  let n = 0;

  const mkLabel = (user = owner) => fx.mkLabel(user, cat.rum, `Layout actions ${(n += 1)}`);
  const own = async (bottle: number, name: string, opts: { primary?: boolean; sort?: number } = {}) =>
    (await m.sql<{ id: number }>(
      `INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary, sort_order, kind) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      bottle, `bottles/${name}.jpg`, `bottles/thumbs/${name}.jpg`, opts.primary ?? false, opts.sort ?? 0, opts.primary ? "catalog" : "life",
    ))[0]!.id;
  const gallery = async (label: number, name: string, opts: { hero?: boolean; sort?: number } = {}) =>
    (await m.sql<{ id: number }>(
      `INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      label, `bottles/${name}.jpg`, `bottles/thumbs/${name}.jpg`, opts.hero ?? false, opts.sort ?? 0,
    ))[0]!.id;
  const layoutRows = (bottle: number) => m.sql<{ bottle_image_id: number | null; label_photo_id: number | null; position: number; hidden: boolean }>(`SELECT bottle_image_id, label_photo_id, position, hidden FROM bottle_photo_layout WHERE bottle_id = $1 ORDER BY position`, bottle);
  const ownRows = (bottle: number) => m.sql<{ id: number; is_primary: boolean; sort_order: number; kind: string }>(`SELECT id, is_primary, sort_order, kind FROM bottle_images WHERE bottle_id = $1 ORDER BY id`, bottle);
  const keys = (photos: Array<{ ref: { kind: string; id: number } }>) => photos.map((photo) => `${photo.ref.kind}:${photo.ref.id}`);
  const own_ = (id: number) => ({ kind: "own" as const, id });
  const label_ = (id: number) => ({ kind: "label" as const, id });

  /** A label with two gallery photos and a bottle with two own photos (the first the primary). */
  async function setup() {
    const label = await mkLabel();
    const l1 = await gallery(label, `l1-${n}`, { hero: true });
    const l2 = await gallery(label, `l2-${n}`, { sort: 1 });
    const bottle = await fx.mkBottle(owner, label);
    const o1 = await own(bottle, `o1-${n}`, { primary: true });
    const o2 = await own(bottle, `o2-${n}`, { sort: 1 });
    return { label, bottle, l1, l2, o1, o2 };
  }

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), "rickhouse-layout-"));
    process.env.UPLOAD_DIR = uploads;
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    session.id = owner;
    store = await import("@/lib/bottles/photo-layout-store");
    save = (await import("../photo-layout-actions")).saveBottlePhotoLayoutAction;
    deleteImage = (await import("../actions")).deleteBottleImageAction;
    removeReleasePhoto = (await import("@/app/(app)/expressions/release-actions")).removeReleasePhotoAction;
    mergeLabels = (await import("@/lib/expressions/merge")).mergeLabels;
  }, 60_000);
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it("lists own photos then the label's by default, and says nothing for a stranger's bottle", async () => {
    const { bottle, l1, l2, o1, o2 } = await setup();
    const photos = (await store.bottlePhotosFor(bottle, owner))!;
    expect(keys(photos.shown)).toEqual([`own:${o1}`, `own:${o2}`, `label:${l1}`, `label:${l2}`]);
    expect(photos.hidden).toEqual([]);
    expect(await store.bottlePhotosFor(bottle, stranger)).toBeNull();
  });

  /** A vintage of the label with a photo (when `photo` is not false), with the bottle moved to it unless `assign` is false. */
  const vintageOf = async (label: number, bottle: number, name: string, opts: { photo?: boolean; assign?: boolean } = {}) => {
    const photo = opts.photo ?? true;
    const [release] = await m.sql<{ id: number }>(
      `INSERT INTO expression_releases (expression_id, name, release_year, photo_path, photo_thumb_path) VALUES ($1, $2, 2023, $3, $4) RETURNING id`,
      label, name, photo ? `bottles/${name}-${n}.jpg` : null, photo ? `bottles/thumbs/${name}-${n}.jpg` : null,
    );
    if (opts.assign ?? true) await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, release!.id, bottle);
    return release!.id;
  };
  const vintage_ = (id: number) => ({ kind: "vintage" as const, id });

  it("lists the vintage's photo between the bottle's own and the label's, with the vintage's name as its note", async () => {
    const { label, bottle, l1, l2, o1, o2 } = await setup();
    const release = await vintageOf(label, bottle, "Batch A");
    const photos = (await store.bottlePhotosFor(bottle, owner))!;
    expect(keys(photos.shown)).toEqual([`own:${o1}`, `own:${o2}`, `vintage:${release}`, `label:${l1}`, `label:${l2}`]);
    expect(photos.shown.find((photo) => photo.ref.kind === "vintage")).toMatchObject({ note: "Batch A (2023)", photoKind: null });
    // The card follows the same order.
    const [card] = await m.sql<{ thumb_path: string }>(`SELECT thumb_path FROM bottle_list WHERE id = $1`, bottle);
    expect(card!.thumb_path).toBe(`bottles/thumbs/o1-${n}.jpg`);
  });

  it("lists no vintage photo for a bottle with no vintage, or a vintage with no photo", async () => {
    const { label, bottle } = await setup();
    expect((await store.bottlePhotosFor(bottle, owner))!.shown.some((photo) => photo.ref.kind === "vintage")).toBe(false);
    await vintageOf(label, bottle, "Bare", { photo: false });
    expect((await store.bottlePhotosFor(bottle, owner))!.shown.some((photo) => photo.ref.kind === "vintage")).toBe(false);
  });

  it("an untouched bottle with a vintage photo and no photos of its own has the vintage's photo first, as the card shows", async () => {
    const label = await mkLabel();
    await gallery(label, `lv-${n}`, { hero: true });
    const bottle = await fx.mkBottle(owner, label);
    const release = await vintageOf(label, bottle, "Vint");
    const photos = (await store.bottlePhotosFor(bottle, owner))!;
    expect(photos.shown[0]!.ref).toEqual(vintage_(release));
    const [card] = await m.sql<{ thumb_path: string }>(`SELECT thumb_path FROM bottle_list WHERE id = $1`, bottle);
    expect(card!.thumb_path).toBe(photos.shown[0]!.thumbPath);
    // A label photo the person places makes it the hero.
    const labelPhoto = photos.shown.find((photo) => photo.ref.kind === "label")!;
    await save(bottle, [labelPhoto.ref], []);
    expect((await store.bottlePhotosFor(bottle, owner))!.shown[0]!.ref).toEqual(labelPhoto.ref);
  });

  it("saves the vintage's photo placed first and hidden, and reads it back", async () => {
    const { label, bottle, l1, o1 } = await setup();
    const release = await vintageOf(label, bottle, "Placed");
    expect(await save(bottle, [vintage_(release), own_(o1), label_(l1)], [])).toMatchObject({ ok: true });
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown).slice(0, 3)).toEqual([`vintage:${release}`, `own:${o1}`, `label:${l1}`]);
    expect(await save(bottle, [own_(o1), label_(l1)], [vintage_(release)])).toMatchObject({ ok: true });
    const photos = (await store.bottlePhotosFor(bottle, owner))!;
    expect(keys(photos.hidden)).toEqual([`vintage:${release}`]);
    expect(photos.shown.some((photo) => photo.ref.kind === "vintage")).toBe(false);
    const rows = await layoutRows(bottle);
    expect(rows.find((row) => row.hidden)).toMatchObject({ bottle_image_id: null, label_photo_id: null });
  });

  it("refuses a vintage photo of another vintage, of a vintage the bottle is not from, or of one with no photo, and writes nothing", async () => {
    const { label, bottle, o1 } = await setup();
    const mine = await vintageOf(label, bottle, "Mine");
    const other = await vintageOf(label, bottle, "Other", { assign: false });
    const bare = await vintageOf(label, bottle, "Bare", { photo: false, assign: false });
    const otherLabel = await mkLabel();
    const foreign = await vintageOf(otherLabel, await fx.mkBottle(owner, otherLabel), "Foreign");
    await save(bottle, [own_(o1), vintage_(mine)], []);
    const before = await layoutRows(bottle);
    for (const bad of [[vintage_(other)], [vintage_(foreign)], [vintage_(99_999_999)], [own_(o1), vintage_(mine), vintage_(mine)]]) {
      expect(await save(bottle, bad, []), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
    expect(await save(bottle, [own_(o1)], [vintage_(other)])).toMatchObject({ ok: false });
    // The bottle's current vintage, but with no photo: nothing to place.
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, bare, bottle);
    expect(await save(bottle, [vintage_(bare)], [])).toMatchObject({ ok: false });
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, mine, bottle);
    expect(await layoutRows(bottle)).toEqual(before);
  });

  it("a layout kept for a vintage the bottle has left is ignored on read, and counts again when it goes back", async () => {
    const { label, bottle, o1 } = await setup();
    const first = await vintageOf(label, bottle, "First");
    const second = await vintageOf(label, bottle, "Second", { assign: false });
    await save(bottle, [vintage_(first), own_(o1)], []);
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown)[0]).toBe(`vintage:${first}`);
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, second, bottle);
    const away = keys((await store.bottlePhotosFor(bottle, owner))!.shown);
    expect(away).not.toContain(`vintage:${first}`);
    expect(away[0]).toBe(`own:${o1}`);
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, first, bottle);
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown)[0]).toBe(`vintage:${first}`);
  });

  it("removing a vintage's photo deletes the layout rows for it, and replacing the photo keeps them", async () => {
    const { label, bottle, o1 } = await setup();
    const release = await vintageOf(label, bottle, "Gone");
    await save(bottle, [own_(o1)], [vintage_(release)]);
    expect(await layoutRows(bottle)).toHaveLength(2);
    // Replacing the photo (what the vintage photo route does): the choice stays.
    await m.sql(`UPDATE expression_releases SET photo_path = $2, photo_thumb_path = $3 WHERE id = $1`, release, `bottles/new-${n}.jpg`, `bottles/thumbs/new-${n}.jpg`);
    expect(await layoutRows(bottle)).toHaveLength(2);
    expect(await removeReleasePhoto(release)).toMatchObject({ ok: true });
    expect(await layoutRows(bottle)).toHaveLength(1);
    // A photo added later is not born hidden.
    await m.sql(`UPDATE expression_releases SET photo_path = $2, photo_thumb_path = $3 WHERE id = $1`, release, `bottles/again-${n}.jpg`, `bottles/thumbs/again-${n}.jpg`);
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown)).toContain(`vintage:${release}`);
  });

  it("merging a label into another leaves no layout row for a vintage a bottle is not from", async () => {
    const survivor = await mkLabel();
    const source = await mkLabel();
    const bottle = await fx.mkBottle(owner, source);
    const mine = await vintageOf(source, bottle, "Same name");
    const theirs = await vintageOf(survivor, await fx.mkBottle(owner, survivor), "Same name", { assign: false });
    await save(bottle, [vintage_(mine)], []);
    await mergeLabels(owner, source, survivor, []);
    const [row] = await m.sql<{ release_id: number | null }>(`SELECT release_id FROM bottles WHERE id = $1`, bottle);
    // The bottle's vintage was the same name as the survivor's, so it is now the survivor's; its old layout row went with the old vintage.
    expect(row!.release_id).toBe(theirs);
    const rows = await m.sql(`SELECT 1 FROM bottle_photo_layout WHERE bottle_id = $1 AND release_id IS NOT NULL AND release_id <> $2`, bottle, theirs);
    expect(rows).toHaveLength(0);
    expect(await store.bottlePhotosFor(bottle, owner)).not.toBeNull();
  });

  it("puts a label photo first and the next read returns that order, and the card follows", async () => {
    const { bottle, l1, l2, o1, o2 } = await setup();
    expect(await save(bottle, [label_(l2), own_(o1), label_(l1), own_(o2)], [])).toMatchObject({ ok: true });
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown)).toEqual([`label:${l2}`, `own:${o1}`, `label:${l1}`, `own:${o2}`]);
    const [card] = await m.sql<{ thumb_path: string }>(`SELECT thumb_path FROM bottle_list WHERE id = $1`, bottle);
    expect(card!.thumb_path).toBe(`bottles/thumbs/l2-${n}.jpg`);
  });

  it("hides a label photo, which is then returned as hidden and can come back", async () => {
    const { bottle, l1, l2, o1, o2 } = await setup();
    await save(bottle, [own_(o1), own_(o2), label_(l2)], [label_(l1)]);
    const photos = (await store.bottlePhotosFor(bottle, owner))!;
    expect(keys(photos.shown)).toEqual([`own:${o1}`, `own:${o2}`, `label:${l2}`]);
    expect(keys(photos.hidden)).toEqual([`label:${l1}`]);
    await save(bottle, [own_(o1), own_(o2), label_(l2), label_(l1)], []);
    expect((await store.bottlePhotosFor(bottle, owner))!.hidden).toEqual([]);
  });

  it("refuses a photo of another bottle, another owner or another label, and writes nothing", async () => {
    const mine = await setup();
    const sameLabelOtherBottle = await fx.mkBottle(owner, mine.label);
    const otherBottlesPhoto = await own(sameLabelOtherBottle, `x-${n}`);
    const otherLabel = await mkLabel();
    const otherLabelsPhoto = await gallery(otherLabel, `y-${n}`);
    const strangerLabel = await mkLabel(stranger);
    const strangersGallery = await gallery(strangerLabel, `z-${n}`);
    const strangerBottle = await fx.mkBottle(stranger, strangerLabel);
    const strangersOwn = await own(strangerBottle, `w-${n}`);
    await save(mine.bottle, [own_(mine.o2), own_(mine.o1)], [label_(mine.l1)]);
    const before = { layout: await layoutRows(mine.bottle), own: await ownRows(mine.bottle) };
    for (const bad of [
      [own_(otherBottlesPhoto)],
      [label_(otherLabelsPhoto)],
      [label_(strangersGallery)],
      [own_(strangersOwn)],
      [own_(mine.o1), own_(99_999_999)],
    ]) {
      expect(await save(mine.bottle, bad, []), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
    expect(await save(mine.bottle, [own_(mine.o1)], [label_(otherLabelsPhoto)])).toMatchObject({ ok: false });
    // An id that is one of this bottle's own photos is not a label photo, so it cannot be hidden.
    expect(await save(mine.bottle, [label_(mine.l2)], [own_(mine.o1)])).toMatchObject({ ok: false });
    expect({ layout: await layoutRows(mine.bottle), own: await ownRows(mine.bottle) }).toEqual(before);
    // Someone else cannot save this bottle's layout at all.
    session.id = stranger;
    expect(await save(mine.bottle, [own_(mine.o1)], [])).toMatchObject({ ok: false });
    session.id = owner;
    expect({ layout: await layoutRows(mine.bottle), own: await ownRows(mine.bottle) }).toEqual(before);
  });

  it("a layout that names none of the bottle's own photos leaves their primary and order alone", async () => {
    const { bottle, l1, o1, o2 } = await setup();
    const before = await ownRows(bottle);
    expect(await save(bottle, [label_(l1)], [])).toMatchObject({ ok: true });
    expect(await ownRows(bottle)).toEqual(before);
    expect(before.find((row) => row.id === o1)).toMatchObject({ is_primary: true });
    // The placed label photo is first on the page; the own photos follow it in their own order.
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown).slice(0, 3)).toEqual([`label:${l1}`, `own:${o1}`, `own:${o2}`]);
  });

  it("refuses a repeated photo, or one both shown and hidden", async () => {
    const { bottle, l1, o1 } = await setup();
    expect(await save(bottle, [own_(o1), own_(o1)], [])).toMatchObject({ ok: false });
    expect(await save(bottle, [label_(l1)], [label_(l1)])).toMatchObject({ ok: false });
    expect(await save(bottle, [own_(o1)], [label_(l1), label_(l1)])).toMatchObject({ ok: false });
    expect(await layoutRows(bottle)).toEqual([]);
  });

  it("makes the first own photo in the order the primary and gives the own photos their order for the phone app", async () => {
    const { bottle, l1, o1, o2 } = await setup();
    const third = await own(bottle, `o3-${n}`, { sort: 2 });
    await save(bottle, [label_(l1), own_(third), own_(o1), own_(o2)], []);
    const rows = await ownRows(bottle);
    const by = (id: number) => rows.find((row) => row.id === id)!;
    expect(by(third)).toMatchObject({ is_primary: true, sort_order: 0, kind: "catalog" });
    expect(by(o1)).toMatchObject({ is_primary: false, sort_order: 1, kind: "life" });
    expect(by(o2)).toMatchObject({ is_primary: false, sort_order: 2, kind: "life" });
    expect(rows.filter((row) => row.is_primary)).toHaveLength(1);
  });

  it("a label photo added afterwards is last, and so is an own photo added afterwards", async () => {
    const { label, bottle, l1, l2, o1, o2 } = await setup();
    await save(bottle, [label_(l2), own_(o2), own_(o1), label_(l1)], []);
    const late = await gallery(label, `late-${n}`, { hero: false, sort: 0 });
    const lateOwn = await own(bottle, `lateown-${n}`, { sort: 0 });
    const shown = keys((await store.bottlePhotosFor(bottle, owner))!.shown);
    expect(shown.slice(0, 4)).toEqual([`label:${l2}`, `own:${o2}`, `own:${o1}`, `label:${l1}`]);
    expect(shown.slice(4).sort()).toEqual([`label:${late}`, `own:${lateOwn}`].sort());
  });

  it("two concurrent saves leave consistent rows with no repeated photo", async () => {
    const { bottle, l1, l2, o1, o2 } = await setup();
    const a = [label_(l1), own_(o1), own_(o2), label_(l2)];
    const b = [own_(o2), label_(l2), own_(o1)];
    const results = await Promise.all([save(bottle, a, []), save(bottle, b, [label_(l1)])]);
    expect(results.every((r) => r.ok)).toBe(true);
    const rows = await layoutRows(bottle);
    const refs = rows.map((row) => (row.bottle_image_id !== null ? `own:${row.bottle_image_id}` : `label:${row.label_photo_id}`));
    expect(new Set(refs).size).toBe(refs.length);
    // Exactly one of the two inputs won whole, not a mixture.
    expect([4, 4]).toContain(rows.length);
    expect(rows.map((row) => row.position)).toEqual([...rows.keys()]);
    expect((await ownRows(bottle)).filter((row) => row.is_primary)).toHaveLength(1);
  });

  it("deleting an own photo takes its layout row and the next own photo becomes the primary", async () => {
    const { bottle, l1, l2, o1, o2 } = await setup();
    await save(bottle, [own_(o1), label_(l1), own_(o2)], []);
    expect(await deleteImage(o1)).toMatchObject({ ok: true });
    const rows = await layoutRows(bottle);
    expect(rows.map((row) => (row.bottle_image_id !== null ? `own:${row.bottle_image_id}` : `label:${row.label_photo_id}`))).toEqual([`label:${l1}`, `own:${o2}`]);
    expect((await ownRows(bottle)).find((row) => row.id === o2)).toMatchObject({ is_primary: true });
    // The label's other photo was never placed, so it follows the placed ones.
    expect(keys((await store.bottlePhotosFor(bottle, owner))!.shown)).toEqual([`label:${l1}`, `own:${o2}`, `label:${l2}`]);
  });
});
