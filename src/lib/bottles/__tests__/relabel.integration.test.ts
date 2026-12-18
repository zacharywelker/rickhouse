import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }) }));

/** Opt-in, like the tournament integration tests: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("relabeling a bottle against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let stranger: number;
  let state: typeof import("../state");
  let actions: typeof import("@/app/(app)/bottles/actions");
  let rows: typeof import("@/lib/bulk-editor/rows");
  let relabel: typeof import("../relabel");

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    session.id = owner;
    state = await import("../state");
    actions = await import("@/app/(app)/bottles/actions");
    rows = await import("@/lib/bulk-editor/rows");
    relabel = await import("../relabel");
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  /** A bottle with a tasting, a tournament entry, and a label-only tasting and entry that stay on the old label. */
  async function mkHistory(user: number, from: number) {
    const bottle = await fx.mkBottle(user, from);
    const [tasting] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id) VALUES ($1, $2, $3) RETURNING id`, user, from, bottle);
    const [labelTasting] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id) VALUES ($1, $2) RETURNING id`, user, from);
    const [t] = await m.sql<{ id: number }>(`INSERT INTO tournaments (owner_id, name, heat_size) VALUES ($1, 'T', 4) RETURNING id`, user);
    const [entry] = await m.sql<{ id: number }>(
      `INSERT INTO tournament_entries (tournament_id, owner_id, bottle_id, expression_id, display_name) VALUES ($1, $2, $3, $4, 'b') RETURNING id`,
      t!.id, user, bottle, from,
    );
    const [labelEntry] = await m.sql<{ id: number }>(
      `INSERT INTO tournament_entries (tournament_id, owner_id, expression_id, display_name) VALUES ($1, $2, $3, 'l') RETURNING id`,
      t!.id, user, from,
    );
    return { bottle, tasting: tasting!.id, labelTasting: labelTasting!.id, entry: entry!.id, labelEntry: labelEntry!.id };
  }

  const labelOf = async (table: "bottles" | "tasting_notes" | "tournament_entries", id: number) =>
    (await m.sql<{ expression_id: number }>(`SELECT expression_id FROM ${table} WHERE id = $1`, id))[0]!.expression_id;
  const bottleOf = async (table: "tasting_notes" | "tournament_entries", id: number) =>
    (await m.sql<{ bottle_id: number | null }>(`SELECT bottle_id FROM ${table} WHERE id = $1`, id))[0]!.bottle_id;

  async function expectFollowed(h: Awaited<ReturnType<typeof mkHistory>>, to: number, from: number) {
    expect(await labelOf("bottles", h.bottle)).toBe(to);
    expect(await labelOf("tasting_notes", h.tasting)).toBe(to);
    expect(await bottleOf("tasting_notes", h.tasting)).toBe(h.bottle);
    expect(await labelOf("tournament_entries", h.entry)).toBe(to);
    expect(await bottleOf("tournament_entries", h.entry)).toBe(h.bottle);
    // Label-only rows stay on the old label.
    expect(await labelOf("tasting_notes", h.labelTasting)).toBe(from);
    expect(await labelOf("tournament_entries", h.labelEntry)).toBe(from);
  }

  it("updateBottle: tastings and entries follow the bottle, label-only ones stay", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "From A");
    const to = await fx.mkLabel(owner, cat.whiskey, "To A");
    const h = await mkHistory(owner, from);
    const out = await state.updateBottle(h.bottle, owner, { columns: { expressionId: to } });
    expect(out).toMatchObject({ ok: true });
    await expectFollowed(h, to, from);
  });

  it("updateBottle: a label that is not the caller's is refused and nothing moves", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "From B");
    const theirs = await fx.mkLabel(stranger, cat.whiskey, "Theirs B");
    const h = await mkHistory(owner, from);
    const out = await state.updateBottle(h.bottle, owner, { columns: { expressionId: theirs } });
    expect(out).toMatchObject({ ok: false, code: "invalid", field: "expressionId" });
    expect(await labelOf("bottles", h.bottle)).toBe(from);
    expect(await labelOf("tasting_notes", h.tasting)).toBe(from);
    expect(await labelOf("tournament_entries", h.entry)).toBe(from);
  });

  it("updateBottle: a bottle with no history relabels, and an unchanged label touches nothing", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "From C");
    const to = await fx.mkLabel(owner, cat.whiskey, "To C");
    const bottle = await fx.mkBottle(owner, from);
    expect(await state.updateBottle(bottle, owner, { columns: { expressionId: to } })).toMatchObject({ ok: true });
    expect(await labelOf("bottles", bottle)).toBe(to);
    const h = await mkHistory(owner, from);
    // xmin changes whenever a row is written, so an unchanged one proves the move did not fire.
    const marks = async () => m.sql(`SELECT 't' AS k, xmin::text FROM tasting_notes WHERE id = $1 UNION ALL SELECT 'e', xmin::text FROM tournament_entries WHERE id = $2`, h.tasting, h.entry);
    const before = await marks();
    expect(await state.updateBottle(h.bottle, owner, { columns: { expressionId: from, notes: "same label" } })).toMatchObject({ ok: true });
    expect(await marks()).toEqual(before);
    expect(await labelOf("tasting_notes", h.tasting)).toBe(from);
  });

  it("the bulk editor: several bottles relabel together with their history, a stranger's label is refused", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "From D");
    const to = await fx.mkLabel(owner, cat.whiskey, "To D");
    const theirs = await fx.mkLabel(stranger, cat.whiskey, "Theirs D");
    const a = await mkHistory(owner, from);
    const b = await mkHistory(owner, from);
    const plain = await fx.mkBottle(owner, from);
    const move = (id: number, expressionId: number) => rows.patchBottleRow(owner, id, { expressionId });
    const res = [await move(a.bottle, to), await move(b.bottle, to), await move(plain, to), await move(a.bottle, theirs)];
    expect(res.map((r) => r.ok)).toEqual([true, true, true, false]);
    await expectFollowed(a, to, from);
    await expectFollowed(b, to, from);
    expect(await labelOf("bottles", plain)).toBe(to);
  });

  it("saveBottleAction: the edit form moves the history too", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "From E");
    const to = await fx.mkLabel(owner, cat.whiskey, "To E");
    const h = await mkHistory(owner, from);
    const form = new FormData();
    form.set("expressionId", String(to));
    form.set("acquisition", "purchase");
    form.set("status", "owned");
    const res = await actions.saveBottleAction(h.bottle, { ok: false, error: "" }, form);
    expect(res).toMatchObject({ ok: true });
    await expectFollowed(h, to, from);
  });

  it("saveBottleAction: another account's label is refused and nothing moves", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "From G");
    const theirs = await fx.mkLabel(stranger, cat.whiskey, "Theirs G");
    const h = await mkHistory(owner, from);
    const form = new FormData();
    form.set("expressionId", String(theirs));
    form.set("acquisition", "purchase");
    form.set("status", "owned");
    const res = await actions.saveBottleAction(h.bottle, { ok: false, error: "" }, form);
    expect(res).toMatchObject({ ok: false, fieldErrors: { expressionId: "Choose one of your labels." } });
    expect(await labelOf("bottles", h.bottle)).toBe(from);
    expect(await labelOf("tasting_notes", h.tasting)).toBe(from);
    expect(await labelOf("tournament_entries", h.entry)).toBe(from);
  });

  it("never touches a stranger's rows", async () => {
    const to = await fx.mkLabel(owner, cat.whiskey, "To F");
    const theirLabel = await fx.mkLabel(stranger, cat.whiskey, "Theirs F");
    const theirs = await mkHistory(stranger, theirLabel);
    // Their bottle id through my session: gone, and their history stays put.
    expect(await state.updateBottle(theirs.bottle, owner, { columns: { expressionId: to } })).toBeNull();
    expect(await rows.patchBottleRow(owner, theirs.bottle, { expressionId: to })).toMatchObject({ ok: false, kind: "gone" });
    expect(await labelOf("bottles", theirs.bottle)).toBe(theirLabel);
    expect(await labelOf("tasting_notes", theirs.tasting)).toBe(theirLabel);
    expect(await labelOf("tournament_entries", theirs.entry)).toBe(theirLabel);
  });
  it("moving a bottle drops layout rows that point at the old label's photos and old vintage, and keeps its own images", async () => {
    const { db } = await import("@/db");
    const photo = (label: number) =>
      m.sql<{ id: number }>(`INSERT INTO expression_photos (expression_id, file_path, thumb_path) VALUES ($1, 'p.jpg', 't.jpg') RETURNING id`, label).then((r) => r[0]!.id);
    const release = (label: number, name: string) =>
      m.sql<{ id: number }>(`INSERT INTO expression_releases (expression_id, name, photo_path, photo_thumb_path) VALUES ($1, $2, 'r.jpg', 'rt.jpg') RETURNING id`, label, name).then((r) => r[0]!.id);
    const from = await fx.mkLabel(owner, cat.whiskey, "From H");
    const to = await fx.mkLabel(owner, cat.whiskey, "To H");
    const [oldPhoto, newPhoto, oldRelease, newRelease] = [await photo(from), await photo(to), await release(from, "Old"), await release(to, "New")];
    const bottle = await fx.mkBottle(owner, from);
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, oldRelease, bottle);
    const [own] = await m.sql<{ id: number }>(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path) VALUES ($1, 'o.jpg', 'ot.jpg') RETURNING id`, bottle);
    const lay = (col: string, id: number, pos: number) => m.sql(`INSERT INTO bottle_photo_layout (bottle_id, ${col}, position) VALUES ($1, $2, $3)`, bottle, id, pos);
    await lay("bottle_image_id", own!.id, 0);
    await lay("label_photo_id", oldPhoto, 1);
    await lay("release_id", oldRelease, 2);
    const heroBefore = await m.sql(`SELECT * FROM bottle_hero_photo($1)`, bottle);

    await m.sql(`UPDATE bottles SET expression_id = $1, release_id = $2 WHERE id = $3`, to, newRelease, bottle);
    await lay("label_photo_id", newPhoto, 3);
    await lay("release_id", newRelease, 4);
    await db.transaction((tx) => relabel.dropStaleLayout(tx, bottle));

    const left = await m.sql<{ bottle_image_id: number | null; label_photo_id: number | null; release_id: number | null }>(
      `SELECT bottle_image_id, label_photo_id, release_id FROM bottle_photo_layout WHERE bottle_id = $1 ORDER BY position`, bottle);
    expect(left).toEqual([
      { bottle_image_id: own!.id, label_photo_id: null, release_id: null },
      { bottle_image_id: null, label_photo_id: newPhoto, release_id: null },
      { bottle_image_id: null, label_photo_id: null, release_id: newRelease },
    ]);
    // bottle_hero_photo() answers from the bottle's current label and vintage, so it reads the same with or without the stale rows.
    expect(heroBefore).toEqual([{ thumb_path: "ot.jpg", is_cutout: null }]);
    expect(await m.sql(`SELECT * FROM bottle_hero_photo($1)`, bottle)).toEqual(heroBefore);
  });
});
