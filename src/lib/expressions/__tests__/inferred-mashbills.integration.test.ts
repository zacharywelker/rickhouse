import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("a mashbill link's inferred mark, saved against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let save: typeof import("../save");
  let schema: typeof import("../schema");
  let patchLabel: typeof import("../label-patch").patchLabel;
  let loadLinks: typeof import("../form-data").loadLinks;
  let linksPayload: typeof import("../links").linksPayload;
  let dbModule: typeof import("@/db");

  beforeAll(async () => {
    m = await connect();
    // connect() has pointed the app at the test database; check before the first write.
    const [current] = await m.sql<{ db: string }>(`SELECT current_database() AS db`);
    expect(current!.db).toContain("test");
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    save = await import("../save");
    schema = await import("../schema");
    patchLabel = (await import("../label-patch")).patchLabel;
    loadLinks = (await import("../form-data")).loadLinks;
    linksPayload = (await import("../links")).linksPayload;
    dbModule = await import("@/db");
  });
  let madeMalt: number | null = null;
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      if (madeMalt !== null) await m.sql(`DELETE FROM categories WHERE id = $1`, madeMalt);
      await m.end();
    }
  });

  async function mashbill(who = owner) {
    return (await m.sql<{ id: number }>(`INSERT INTO mashbills (owner_id, name) VALUES ($1, $2::text) RETURNING id`, who, `Mash ${Math.random()}`))[0]!.id;
  }
  async function distillery(who = owner) {
    return (await m.sql<{ id: number }>(`INSERT INTO distilleries (owner_id, name, slug) VALUES ($1, $2::text, $3::text) RETURNING id`, who, `Dist ${Math.random()}`, `d-${Math.random()}`))[0]!.id;
  }
  /** A label with these mashbills linked in order, each with its mark. */
  async function labelWith(who: number, marks: Array<[number, boolean]>, name = "Inferred") {
    const label = await fx.mkLabel(who, cat.whiskey, `${name} ${Math.random()}`);
    for (const [position, [id, inferred]] of marks.entries()) {
      await m.sql(`INSERT INTO expression_mashbills (expression_id, mashbill_id, position, share_pct, is_inferred) VALUES ($1, $2, $3, 50, $4)`, label, id, position, inferred);
    }
    return label;
  }
  const marksOf = async (label: number) =>
    Object.fromEntries((await m.sql<{ mashbill_id: number; is_inferred: boolean }>(`SELECT mashbill_id, is_inferred FROM expression_mashbills WHERE expression_id = $1`, label)).map((r) => [r.mashbill_id, r.is_inferred]));
  const orderOf = async (label: number) =>
    (await m.sql<{ mashbill_id: number }>(`SELECT mashbill_id FROM expression_mashbills WHERE expression_id = $1 ORDER BY position`, label)).map((r) => r.mashbill_id);
  /** Rows as a caller sends them: JSON through the same parser the routes use. */
  const rows = (list: Array<Record<string, unknown>>) => schema.parseLinks(JSON.stringify(list));
  const patch = (label: number, links: { distilleries?: Array<Record<string, unknown>>; mashbills: Array<Record<string, unknown>> }) =>
    patchLabel(owner, label, { facts: {}, links: { distilleries: rows(links.distilleries ?? []), mashbills: rows(links.mashbills), finishes: [] } });

  it("keeps each mark when rows arrive without one, reordered and with a new share", async () => {
    const [a, b] = [await mashbill(), await mashbill()];
    const label = await labelWith(owner, [[a, true], [b, false]]);
    expect(await patch(label, { mashbills: [{ id: b, amount: 70 }, { id: a, amount: 30 }] })).toEqual({ ok: true });
    expect(await orderOf(label)).toEqual([b, a]);
    expect(await marksOf(label)).toEqual({ [a]: true, [b]: false });
  });

  it("clears the mark for false and sets it for true", async () => {
    const [a, b] = [await mashbill(), await mashbill()];
    const label = await labelWith(owner, [[a, true], [b, false]]);
    expect(await patch(label, { mashbills: [{ id: a, amount: 50, inferred: false }, { id: b, amount: 50, inferred: true }] })).toEqual({ ok: true });
    expect(await marksOf(label)).toEqual({ [a]: false, [b]: true });
  });

  it("does not bring the mark back for a mashbill removed in one save and added in a later one", async () => {
    const [a, b] = [await mashbill(), await mashbill()];
    const label = await labelWith(owner, [[a, true], [b, false]]);
    expect(await patch(label, { mashbills: [{ id: b, amount: 100 }] })).toEqual({ ok: true });
    expect(await marksOf(label)).toEqual({ [b]: false });
    expect(await patch(label, { mashbills: [{ id: a, amount: 50 }, { id: b, amount: 50 }] })).toEqual({ ok: true });
    expect(await marksOf(label)).toEqual({ [a]: false, [b]: false });
  });

  it("keeps the mark when only the distillery list changes", async () => {
    const [a, d] = [await mashbill(), await distillery()];
    const label = await labelWith(owner, [[a, true]]);
    expect(await patch(label, { distilleries: [{ id: d, amount: 100 }], mashbills: [{ id: a, amount: 50 }] })).toEqual({ ok: true });
    expect(await marksOf(label)).toEqual({ [a]: true });
  });

  it("stores false for a new label saved with the mark omitted, and the mark when it is sent", async () => {
    const [a, b] = [await mashbill(), await mashbill()];
    const [brand] = await m.sql<{ id: number }>(`INSERT INTO brands (name, slug, owner_id) VALUES ($1::text, $2::text, $3) RETURNING id`, `B ${Math.random()}`, `b-${Math.random()}`, owner);
    const label = await dbModule.db.transaction((tx) =>
      save.writeLabel(tx, owner, null, { brandId: brand!.id, categoryId: cat.whiskey, name: `New ${Math.random()}`, slug: `n-${Math.random()}` },
        { distilleries: [], mashbills: rows([{ id: a, amount: 50 }, { id: b, amount: 50, inferred: true }]), finishes: [] }));
    expect(await marksOf(label)).toEqual({ [a]: false, [b]: true });
    await m.sql(`DELETE FROM expressions WHERE id = $1`, label);
  });

  it("loads the mark, and saving exactly what the web form would send changes nothing", async () => {
    const [a, b, d] = [await mashbill(), await mashbill(), await distillery()];
    const label = await labelWith(owner, [[a, true], [b, false]]);
    await m.sql(`INSERT INTO expression_distilleries (expression_id, distillery_id, is_inferred) VALUES ($1, $2, true)`, label, d);
    const loaded = await loadLinks(label);
    expect(loaded.mashbills.map((r) => [r.id, r.inferred])).toEqual([[a, true], [b, false]]);
    const before = await m.sql(`SELECT mashbill_id, position, share_pct, is_inferred FROM expression_mashbills WHERE expression_id = $1 ORDER BY position`, label);
    expect(await patch(label, { distilleries: JSON.parse(linksPayload(loaded.distilleries)), mashbills: JSON.parse(linksPayload(loaded.mashbills)) })).toEqual({ ok: true });
    expect(await m.sql(`SELECT mashbill_id, position, share_pct, is_inferred FROM expression_mashbills WHERE expression_id = $1 ORDER BY position`, label)).toEqual(before);
    expect(await m.sql(`SELECT is_inferred FROM expression_distilleries WHERE expression_id = $1`, label)).toEqual([{ is_inferred: true }]);
  });

  it("leaves another label of the same mashbill, and another account's, alone", async () => {
    const mine = await mashbill();
    const other = await fx.mkUser();
    const theirs = await mashbill(other);
    const first = await labelWith(owner, [[mine, true]], "First");
    const second = await labelWith(owner, [[mine, true]], "Second");
    const foreign = await labelWith(other, [[theirs, true]], "Foreign");
    expect(await patch(first, { mashbills: [{ id: mine, amount: 100, inferred: false }] })).toEqual({ ok: true });
    expect(await marksOf(first)).toEqual({ [mine]: false });
    expect(await marksOf(second)).toEqual({ [mine]: true });
    expect(await marksOf(foreign)).toEqual({ [theirs]: true });
  });

  /** What a label's mashbill links are, in order: ids, shares and marks. */
  const stateOf = (label: number) =>
    m.sql<{ mashbill_id: number; share: number | null; is_inferred: boolean }>(`SELECT mashbill_id, share_pct::float AS share, is_inferred FROM expression_mashbills WHERE expression_id = $1 ORDER BY position`, label);
  const write = (label: number, list: Array<Record<string, unknown>>) =>
    dbModule.db.transaction((tx) => save.writeLabel(tx, owner, label, { categoryId: cat.whiskey, description: `d ${Math.random()}` }, { distilleries: [], mashbills: rows(list), finishes: [] }));

  describe("writeLabel on an existing label", () => {
    it("keeps the marks for omitted rows, sets true, clears false, and ids, order and shares come out as sent", async () => {
      const [a, b] = [await mashbill(), await mashbill()];
      const label = await labelWith(owner, [[a, true], [b, false]]);
      await write(label, [{ id: b, amount: 60 }, { id: a, amount: 40 }]);
      expect(await stateOf(label)).toEqual([{ mashbill_id: b, share: 60, is_inferred: false }, { mashbill_id: a, share: 40, is_inferred: true }]);
      await write(label, [{ id: b, amount: 60, inferred: true }, { id: a, amount: 40, inferred: false }]);
      expect(await stateOf(label)).toEqual([{ mashbill_id: b, share: 60, is_inferred: true }, { mashbill_id: a, share: 40, is_inferred: false }]);
    });

    it("changes nothing when saving exactly linksPayload(loadLinks)", async () => {
      const [a, b] = [await mashbill(), await mashbill()];
      const label = await labelWith(owner, [[a, true], [b, false]]);
      const before = await stateOf(label);
      await write(label, JSON.parse(linksPayload((await loadLinks(label)).mashbills)));
      expect(await stateOf(label)).toEqual(before);
      expect(before.map((r) => [r.mashbill_id, r.is_inferred])).toEqual([[a, true], [b, false]]);
    });
  });

  describe("a single malt label, whose recipe is fixed", () => {
    let malt: number;
    beforeAll(async () => {
      const [found] = await m.sql<{ id: number }>(`SELECT id FROM categories WHERE slug = 'american-single-malt'`);
      if (found) malt = found.id;
      else {
        malt = (await m.sql<{ id: number }>(`INSERT INTO categories (name, slug, field_group) VALUES ('American Single Malt', 'american-single-malt', 'whiskey') RETURNING id`))[0]!.id;
        madeMalt = malt;
      }
    });
    const writeMalt = (label: number, list: Array<Record<string, unknown>>) =>
      dbModule.db.transaction((tx) => save.writeLabel(tx, owner, label, { categoryId: malt, description: `d ${Math.random()}` }, { distilleries: [], mashbills: rows(list), finishes: [] }));

    const maltLabel = async () => {
      const label = await fx.mkLabel(owner, malt, `Malt ${Math.random()}`);
      await writeMalt(label, []);
      return label;
    };
    it("keeps a stored true when the mark is omitted, clears it for false, and keeps true for true", async () => {
      const label = await maltLabel();
      const [link] = await stateOf(label);
      expect(link).toMatchObject({ is_inferred: false });
      const id = link!.mashbill_id;
      await m.sql(`UPDATE expression_mashbills SET is_inferred = true WHERE expression_id = $1`, label);
      await writeMalt(label, [{ id: 999999, amount: 100 }]);
      expect(await stateOf(label)).toEqual([{ mashbill_id: id, share: null, is_inferred: true }]);
      await writeMalt(label, [{ id, amount: 100, inferred: false }]);
      expect((await stateOf(label))[0]).toMatchObject({ mashbill_id: id, is_inferred: false });
      await writeMalt(label, [{ id, amount: 100, inferred: true }]);
      expect((await stateOf(label))[0]).toMatchObject({ mashbill_id: id, is_inferred: true });
      await writeMalt(label, [{ id, amount: 100, inferred: true }]);
      expect((await stateOf(label))[0]).toMatchObject({ mashbill_id: id, is_inferred: true });
    });
  });
});
