import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { tastingPatchSchema } from "@/lib/expressions/schema";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: session.id }) }));

/** Opt-in: TOURNAMENT_TEST_DATABASE_URL must name a throwaway migrated database. */
describe.skipIf(!url)("queryTastings, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let stranger: number;
  let label: number;
  let bottle: number;
  let high: number;
  let low: number;
  let unrated: number;
  let category: string;
  let queryTastings: typeof import("@/lib/tastings").queryTastings;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    const cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    session.id = owner;
    label = await fx.mkLabel(owner, cat.whiskey, "Orchard Reserve");
    const rum = await fx.mkLabel(owner, cat.rum, "Island Glass");
    await m.sql(`UPDATE brands SET name = $1 WHERE id = (SELECT brand_id FROM expressions WHERE id = $2)`, "Copper Lantern", label);
    category = (await m.sql<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, cat.whiskey))[0]!.name;
    bottle = await fx.mkBottle(owner, label, { pickName: "Journal Pick" });
    const [release] = await m.sql<{ id: number }>(`INSERT INTO expression_releases (expression_id, name) VALUES ($1, $2) RETURNING id`, label, "Winter Batch");
    await m.sql(`UPDATE bottles SET is_single_barrel = true, is_single_barrel_pick = true, picked_by = $1, barrel_number = $2, batch = $3, release_year = 2025, release_id = $4, is_open = true, fill_pct = 60, date_opened = '2026-11-02' WHERE id = $5`, "Journal Club", "42", "J1", release!.id, bottle);
    const [a] = await m.sql<{ id: number }>(
      `INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, tasted_on, rating, nose, palate, finish, overall, tasted_at, tags) VALUES ($1, $2, $3, '2026-12-01', 8.5, $4, $5, $6, $7, $8, $9) RETURNING id`,
      owner, label, bottle, "Orange blossom", "Toasted pecan", "Lingering pepper", "Velvet evening", "Library bar", ["bourbon/sweet/confectionary/caramel"],
    );
    high = a!.id;
    const [b] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, tasted_on, rating, source, tags) VALUES ($1, $2, '2026-12-02', 6, 'bar', $3) RETURNING id`, owner, rum, ["rum/sweet/caramel"]);
    low = b!.id;
    const [c] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, tasted_on) VALUES ($1, $2, '2026-12-02') RETURNING id`, owner, label);
    unrated = c!.id;
    const foreignLabel = await fx.mkLabel(stranger, cat.whiskey, "Orchard Reserve");
    await m.sql(`INSERT INTO tasting_notes (owner_id, expression_id, overall) VALUES ($1, $2, $3)`, stranger, foreignLabel, "Velvet evening");
    ({ queryTastings } = await import("@/lib/tastings"));
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("searches brand, label, all four texts, place and flavor words case-insensitively", async () => {
    for (const q of ["COPPER LANTERN", "Orchard", "blossom", "pecan", "pepper", "Velvet", "Library"]) {
      const result = await queryTastings(owner, { page: 1, size: 30, q });
      expect(result.total, q).toBe(q === "Orchard" || q === "COPPER LANTERN" ? 2 : 1);
      expect(result.rows.map((row) => row.id), q).toContain(high);
      expect(result.rows, q).toHaveLength(result.total);
    }
    const flavors = await queryTastings(owner, { page: 1, size: 30, q: "caramel" });
    expect(flavors.total).toBe(2);
    expect(flavors.rows.map((row) => row.id)).toEqual([low, high]);
    expect((await queryTastings(owner, { page: 1, size: 30, q: "confectionary" })).total).toBe(0);
    // Every word may match a different field: brand plus label name, or the nose plus the palate.
    expect((await queryTastings(owner, { page: 1, size: 30, q: "lantern orchard" })).total).toBe(2);
    expect((await queryTastings(owner, { page: 1, size: 30, q: "orange pecan" })).rows.map((row) => row.id)).toEqual([high]);
    expect((await queryTastings(owner, { page: 1, size: 30, q: "orange nonexistent" })).total).toBe(0);
  });

  it("treats LIKE metacharacters and SQL-shaped input as literal search text", async () => {
    for (const q of ["50%", "_", "\\", "' OR true --"]) {
      const result = await queryTastings(owner, { page: 1, size: 30, q });
      expect(result.total, q).toBe(0);
      expect(result.rows, q).toEqual([]);
    }
    expect((await queryTastings(owner, { page: 1, size: 30, q: "  " })).total).toBe(3);
  });

  it("sorts ratings with nulls last in both directions and uses date then id for newest", async () => {
    for (const [sort, ids] of [
      ["new", [unrated, low, high]],
      ["high", [high, low, unrated]],
      ["low", [low, high, unrated]],
    ] as const) {
      expect((await queryTastings(owner, { page: 1, size: 30, sort })).rows.map((row) => row.id)).toEqual(ids);
    }
  });

  it("applies category, inclusive rating and flavor-word filters to both count and rows", async () => {
    for (const [filters, ids] of [
      [{ category }, [unrated, high]],
      [{ minRating: 8.5 }, [high]],
      [{ minRating: 6 }, [low, high]],
      [{ flavor: "caramel" }, [low, high]],
      [{ flavor: "bourbon/sweet/confectionary/caramel" }, []],
      [{ category, minRating: 8.5, flavor: "caramel", q: "Velvet" }, [high]],
    ] as const) {
      const result = await queryTastings(owner, { page: 1, size: 30, ...filters });
      expect(result.total).toBe(ids.length);
      expect(result.rows.map((row) => row.id)).toEqual(ids);
    }
  });

  it("clamps pages, including empty history, after applying filters", async () => {
    const result = await queryTastings(owner, { page: 99, size: 2 });
    expect(result).toMatchObject({ total: 3, pageCount: 2, page: 2 });
    expect(result.rows.map((row) => row.id)).toEqual([high]);
    expect((await queryTastings(owner, { page: 0, size: 2 })).page).toBe(1);
    const empty = await queryTastings(owner, { page: 99, size: 2, q: "no matching text" });
    expect(empty).toEqual({ total: 0, pageCount: 1, page: 1, rows: [] });
  });

  it("adds bottle state and provenance while retaining the existing row fields", async () => {
    const { rows } = await queryTastings(owner, { page: 1, size: 30 });
    expect(rows.find((row) => row.id === high)).toMatchObject({
      bottleId: bottle, expressionId: label, labelId: label, category, categoryName: category,
      brand: "Copper Lantern", name: "Orchard Reserve", source: "owned", tastedAt: "Library bar",
      tastedOn: "2026-12-01", rating: "8.5", tags: ["bourbon/sweet/confectionary/caramel"],
      nose: "Orange blossom", palate: "Toasted pecan", finish: "Lingering pepper", overall: "Velvet evening", thumbPath: null, thumbIsCutout: null,
      bottleIsOpen: true, fillPct: 60, dateOpened: "2026-11-02",
      provenance: { singleBarrel: true, privateSelection: true, pickName: "Journal Pick", pickedBy: "Journal Club", barrelNumber: "42", vintage: "Winter Batch", batch: "J1", releaseYear: 2025 },
    });
    expect(rows.find((row) => row.id === high)?.fieldGroup).toBe("whiskey");
    expect(rows.find((row) => row.id === low)?.fieldGroup).toBe("rum");
    expect(rows.find((row) => row.id === unrated)).toMatchObject({ bottleId: null, provenance: null, fillPct: null, bottleIsOpen: null, dateOpened: null });
  });

  it("passes the new filters through GET, preserves aliases and reports the clamped page", async () => {
    const { GET } = await import("@/app/api/v1/tastings/route");
    const read = async (params: URLSearchParams) => {
      const response = await GET(new NextRequest(`https://rickhouse.example.com/api/v1/tastings?${params}`));
      expect(response.status).toBe(200);
      return response.json();
    };
    const filtered = await read(new URLSearchParams({ page: "99", size: "1", q: "Velvet", sort: "high", category, minRating: "8.5", flavor: "caramel" }));
    expect(filtered).toMatchObject({ page: 1, pageCount: 1, total: 1, tastings: [{ id: high, expressionId: label, labelId: label, category, categoryName: category }] });
    const sorted = await read(new URLSearchParams({ sort: "high" }));
    expect(sorted.tastings.map((row: { id: number }) => row.id)).toEqual([high, low, unrated]);
    const fallback = await read(new URLSearchParams({ sort: "invalid", minRating: "invalid" }));
    expect(fallback.tastings.map((row: { id: number }) => row.id)).toEqual([unrated, low, high]);
  });
});

describe.skipIf(!url)("journal tasting queries, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cats: Awaited<ReturnType<Fixtures["mkCategories"]>>;
  let queries: typeof import("@/lib/tastings");

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    cats = await fx.mkCategories();
    queries = await import("@/lib/tastings");
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  async function pour(owner: number, label: number, date = "2026-12-01", rating: number | null = null) {
    const [row] = await m.sql<{ id: number }>(
      `INSERT INTO tasting_notes (owner_id, expression_id, tasted_on, rating) VALUES ($1, $2, $3, $4) RETURNING id`,
      owner, label, date, rating,
    );
    return row!.id;
  }

  it("returns only the owner's label history, newest date then id, with the shared row shape", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "History");
    const other = await fx.mkLabel(owner, cats.rum, "Other label");
    const foreign = await fx.mkLabel(stranger, cats.whiskey, "Foreign label");
    const first = await pour(owner, label);
    const second = await pour(owner, label, "2026-12-02");
    const third = await pour(owner, label, "2026-12-02");
    await pour(owner, other);
    await pour(stranger, foreign);

    const rows = await queries.queryLabelTastings(owner, label);
    expect(rows.map((row) => row.id)).toEqual([third, second, first]);
    const history = await queries.queryTastings(owner, { page: 1, size: 30 });
    expect(rows).toEqual(history.rows.filter((row) => row.labelId === label));
    expect(await queries.queryLabelTastings(stranger, label)).toEqual([]);
    expect(await queries.queryLabelTastings(owner, foreign)).toEqual([]);
  });

  it("counts only the owner's tastings", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Count");
    const foreign = await fx.mkLabel(stranger, cats.whiskey, "Count foreign");
    await pour(owner, label);
    await pour(owner, label, "2026-12-02");
    await pour(stranger, foreign);
    expect(await queries.countTastings(owner)).toBe(2);
    expect(await queries.countTastings(stranger)).toBe(1);
  });

  it("caps label history at the newest 500 pours", async () => {
    const owner = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Long history");
    const inserted = await m.sql<{ id: number }>(
      `INSERT INTO tasting_notes (owner_id, expression_id, tasted_on) SELECT $1, $2, $3::date FROM generate_series(1, 501) RETURNING id`,
      owner, label, "2026-12-01",
    );
    const rows = await queries.queryLabelTastings(owner, label);
    expect(rows).toHaveLength(500);
    expect(rows.map((row) => row.id)).toEqual(inserted.map((row) => row.id).sort((a, b) => b - a).slice(0, 500));
  });

  it("deduplicates compare ids before keeping four, preserving request order and row shape", async () => {
    const owner = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Compare");
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await pour(owner, label));
    const requested = [ids[2]!, ids[0]!, ids[4]!, ids[1]!];
    const rows = await queries.queryTastingsByIds(owner, [ids[2]!, ids[2]!, ids[0]!, ids[4]!, ids[1]!, ids[3]!]);
    expect(rows.map((row) => row.id)).toEqual(requested);
    const history = await queries.queryTastings(owner, { page: 1, size: 30 });
    expect(rows).toEqual(requested.map((id) => history.rows.find((row) => row.id === id)));
    expect(await queries.queryTastingsByIds(owner, [])).toEqual([]);
  });

  it("silently drops foreign and missing compare ids after taking the first four", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Own compare");
    const foreignLabel = await fx.mkLabel(stranger, cats.whiskey, "Foreign compare");
    const first = await pour(owner, label);
    const second = await pour(owner, label);
    const fifth = await pour(owner, label);
    const foreign = await pour(stranger, foreignLabel);
    expect((await queries.queryTastingsByIds(owner, [second, foreign, -1, first, fifth])).map((row) => row.id)).toEqual([second, first]);
  });

  it("counts all pours since the inclusive tasted_on date and leads by raw rated average", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const bourbon = await fx.mkLabel(owner, cats.whiskey, "Weekly bourbon");
    const rum = await fx.mkLabel(owner, cats.rum, "Weekly rum");
    const foreign = await fx.mkLabel(stranger, cats.whiskey, "Foreign week");
    await pour(owner, bourbon, "2026-12-01", 8);
    await pour(owner, bourbon, "2026-12-02", 9);
    await pour(owner, bourbon, "2026-12-03", 9);
    await pour(owner, rum, "2026-12-02", 8.6);
    await pour(owner, bourbon, "2026-12-02");
    await pour(owner, rum, "2026-11-30", 10);
    await pour(stranger, foreign, "2026-12-02", 10);
    const name = (await m.sql<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, cats.whiskey))[0]!.name;
    const summary = await queries.queryWeekSummary(owner, "2026-12-01");
    expect(summary.count).toBe(5);
    expect(summary.leader?.category).toBe(name);
    expect(summary.leader?.average).toBeCloseTo(26 / 3, 10);
    expect(typeof summary.leader?.average).toBe("number");
  });

  it("breaks equal averages by rated pour count, excluding unrated pours", async () => {
    const owner = await fx.mkUser();
    const bourbon = await fx.mkLabel(owner, cats.whiskey, "Tie bourbon");
    const rum = await fx.mkLabel(owner, cats.rum, "Tie rum");
    await pour(owner, bourbon, "2026-12-01", 8.5);
    await pour(owner, bourbon);
    await pour(owner, bourbon);
    await pour(owner, rum, "2026-12-01", 8);
    await pour(owner, rum, "2026-12-02", 9);
    const name = (await m.sql<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, cats.rum))[0]!.name;
    expect(await queries.queryWeekSummary(owner, "2026-12-01")).toEqual({ count: 5, leader: { category: name, average: 8.5 } });
  });

  it("breaks equal averages and rated counts alphabetically", async () => {
    const owner = await fx.mkUser();
    const rum = await fx.mkLabel(owner, cats.rum, "Alphabetical rum");
    const bourbon = await fx.mkLabel(owner, cats.whiskey, "Alphabetical bourbon");
    await pour(owner, rum, "2026-12-01", 8.5);
    await pour(owner, bourbon, "2026-12-01", 8.5);
    const name = (await m.sql<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, cats.whiskey))[0]!.name;
    expect(await queries.queryWeekSummary(owner, "2026-12-01")).toEqual({ count: 2, leader: { category: name, average: 8.5 } });
  });

  it("returns no leader for an unrated or empty week, including a rating of zero when present", async () => {
    const owner = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Unrated week");
    await pour(owner, label);
    await pour(owner, label, "2026-11-30", 10);
    expect(await queries.queryWeekSummary(owner, "2026-12-01")).toEqual({ count: 1, leader: null });
    expect(await queries.queryWeekSummary(owner, "2026-12-02")).toEqual({ count: 0, leader: null });
    await pour(owner, label, "2026-12-02", 0);
    const name = (await m.sql<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, cats.whiskey))[0]!.name;
    expect(await queries.queryWeekSummary(owner, "2026-12-02")).toEqual({ count: 1, leader: { category: name, average: 0 } });
  });

  it("finds the page that holds a tasting under the same sort and size, across page boundaries, ties and unrated pours", async () => {
    const owner = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Paging");
    const ids: number[] = [];
    // Same days and same ratings on purpose (ties fall to date, then id), and unrated pours among them.
    for (const [date, rating] of [["2026-12-01", 7], ["2026-12-01", 7], ["2026-12-02", null], ["2026-12-03", 9], ["2026-12-03", null], ["2026-12-04", 7.5], ["2026-12-05", 7], ["2026-12-06", 2], ["2026-12-06", null], ["2026-12-07", 9]] as const) {
      ids.push(await pour(owner, label, date, rating));
    }
    for (const sort of ["new", "high", "low"] as const) {
      for (const size of [3, 4, 10]) {
        for (let page = 1; page <= Math.ceil(ids.length / size); page++) {
          const { rows } = await queries.queryTastings(owner, { page, size, sort });
          for (const row of rows) expect(await queries.tastingPage(owner, row.id, { page: 1, size, sort }), `${sort} size ${size} id ${row.id}`).toBe(page);
        }
      }
    }
    // Newest first with 3 a page: the 4th newest is the first row of page 2.
    const newest = (await queries.queryTastings(owner, { page: 1, size: 10 })).rows.map((row) => row.id);
    expect(await queries.tastingPage(owner, newest[2]!, { page: 1, size: 3 })).toBe(1);
    expect(await queries.tastingPage(owner, newest[3]!, { page: 1, size: 3 })).toBe(2);
    // High first puts unrated last: the oldest-listed unrated pour is on the last page.
    expect(await queries.tastingPage(owner, ids[2]!, { page: 1, size: 3, sort: "high" })).toBe(4);
  });

  it("gives null for a tasting a filter leaves out, a missing one, and another owner's", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Filtered");
    const foreignLabel = await fx.mkLabel(stranger, cats.whiskey, "Filtered");
    const low = await pour(owner, label, "2026-12-01", 5);
    const high = await pour(owner, label, "2026-12-02", 9);
    const foreign = await pour(stranger, foreignLabel, "2026-12-01", 9);
    expect(await queries.tastingPage(owner, low, { page: 1, size: 10, minRating: 8 })).toBeNull();
    expect(await queries.tastingPage(owner, high, { page: 1, size: 10, minRating: 8 })).toBe(1);
    expect(await queries.tastingPage(owner, 2_000_000_000, { page: 1, size: 10 })).toBeNull();
    expect(await queries.tastingPage(owner, foreign, { page: 1, size: 10 })).toBeNull();
    expect(await queries.tastingPage(owner, low, { page: 1, size: 10, q: "no such words" })).toBeNull();
  });
  it("deletes a tasting returning its label and bottle, and gives null for another owner's or a missing one", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const label = await fx.mkLabel(owner, cats.whiskey, "Delete returning");
    const bottle = await fx.mkBottle(owner, label);
    const [row] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, tasted_on) VALUES ($1, $2, $3, '2026-12-01') RETURNING id`, owner, label, bottle);
    const bare = await pour(owner, label);
    expect(await queries.deleteTastingReturning(stranger, row!.id)).toBeNull();
    expect(await queries.deleteTastingReturning(owner, 2_000_000_000)).toBeNull();
    expect(await queries.deleteTastingReturning(owner, row!.id)).toEqual({ labelId: label, bottleId: bottle });
    expect(await queries.deleteTastingReturning(owner, row!.id)).toBeNull();
    expect(await queries.deleteTasting(owner, bare)).toBe(true);
    expect(await queries.deleteTasting(owner, bare)).toBe(false);
  });

  it("lists the distinct category names of the owner's tastings, sorted, and no one else's", async () => {
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const whiskeyLabel = await fx.mkLabel(owner, cats.whiskey, "Cats One");
    const rumLabel = await fx.mkLabel(owner, cats.rum, "Cats Two");
    const foreign = await fx.mkLabel(stranger, cats.whiskey, "Cats Foreign");
    await pour(owner, whiskeyLabel);
    await pour(owner, whiskeyLabel, "2026-12-02");
    await pour(owner, rumLabel);
    await pour(stranger, foreign);
    const names = await Promise.all([cats.whiskey, cats.rum].map(async (id) => (await m.sql<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, id))[0]!.name));
    expect(await queries.tastingCategories(owner)).toEqual([...new Set(names)].sort((a, b) => a.localeCompare(b)));
    expect(await queries.tastingCategories(owner)).toHaveLength(2);
    expect(await queries.tastingCategories(stranger)).toEqual([names[0]]);
    expect(await queries.tastingCategories(await fx.mkUser())).toEqual([]);
  });

  describe("updateTasting's bottle", () => {
    // What the route and the action hand over: the patch schema's output (the real parse fills the optional fields).
    const edit = tastingPatchSchema.parse({ tastedOn: "2026-12-03", overall: "Edited" });
    async function owned(owner: number, label: number, bottle: number | null, source = "owned") {
      const [row] = await m.sql<{ id: number }>(
        `INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, source, tasted_on) VALUES ($1, $2, $3, $4, '2026-12-01') RETURNING id`,
        owner, label, bottle, source,
      );
      return row!.id;
    }
    const stored = async (id: number) => (await m.sql<{ bottle_id: number | null; source: string; overall: string | null }>(`SELECT bottle_id, source, overall FROM tasting_notes WHERE id = $1`, id))[0]!;

    it("keeps the bottle when bottleId is not sent", async () => {
      const owner = await fx.mkUser();
      const label = await fx.mkLabel(owner, cats.whiskey, "Patch keep");
      const bottle = await fx.mkBottle(owner, label);
      const id = await owned(owner, label, bottle);
      expect(await queries.updateTasting(owner, id, edit)).toEqual({ ok: true, id, bottleId: bottle });
      expect(await stored(id)).toEqual({ bottle_id: bottle, source: "owned", overall: "Edited" });
    });

    it("moves the tasting to another bottle of the same label and makes it owned", async () => {
      const owner = await fx.mkUser();
      const label = await fx.mkLabel(owner, cats.whiskey, "Patch move");
      const first = await fx.mkBottle(owner, label);
      const second = await fx.mkBottle(owner, label);
      const id = await owned(owner, label, first);
      expect(await queries.updateTasting(owner, id, { ...edit, bottleId: second })).toEqual({ ok: true, id, bottleId: second });
      expect(await stored(id)).toMatchObject({ bottle_id: second, source: "owned" });
      // A pour from elsewhere gains a bottle: the source becomes owned whatever was posted.
      const bar = await owned(owner, label, null, "bar");
      expect(await queries.updateTasting(owner, bar, { ...edit, source: "bar", bottleId: first })).toMatchObject({ ok: true, bottleId: first });
      expect(await stored(bar)).toMatchObject({ bottle_id: first, source: "owned" });
    });

    it("refuses another label's bottle and another owner's bottle, leaving the row as it was", async () => {
      const owner = await fx.mkUser();
      const stranger = await fx.mkUser();
      const label = await fx.mkLabel(owner, cats.whiskey, "Patch own");
      const otherLabel = await fx.mkLabel(owner, cats.whiskey, "Patch other label");
      const foreignLabel = await fx.mkLabel(stranger, cats.whiskey, "Patch foreign");
      const bottle = await fx.mkBottle(owner, label);
      const id = await owned(owner, label, bottle);
      for (const wrong of [await fx.mkBottle(owner, otherLabel), await fx.mkBottle(stranger, foreignLabel), 2_000_000_000]) {
        expect(await queries.updateTasting(owner, id, { ...edit, bottleId: wrong })).toMatchObject({ ok: false, status: 422, fields: { bottleId: "That isn't one of your bottles of this label." } });
      }
      expect(await stored(id)).toEqual({ bottle_id: bottle, source: "owned", overall: null });
    });

    it("fails closed on a bottleId of any other type, leaving the row as it was", async () => {
      const owner = await fx.mkUser();
      const label = await fx.mkLabel(owner, cats.whiskey, "Patch closed");
      const bottle = await fx.mkBottle(owner, label);
      const id = await owned(owner, label, bottle);
      for (const bad of [String(bottle), "5", 1.5, true, {}]) {
        expect(await queries.updateTasting(owner, id, { ...edit, bottleId: bad as unknown as number }), String(bad)).toMatchObject({ ok: false, status: 422, fields: { bottleId: expect.any(String) } });
      }
      expect(await stored(id)).toEqual({ bottle_id: bottle, source: "owned", overall: null });
    });

    it("null removes the bottle and stores the posted remote source; owned is refused", async () => {
      const owner = await fx.mkUser();
      const label = await fx.mkLabel(owner, cats.whiskey, "Patch null");
      const bottle = await fx.mkBottle(owner, label);
      const id = await owned(owner, label, bottle);
      expect(await queries.updateTasting(owner, id, { ...edit, source: "owned", bottleId: null })).toMatchObject({ ok: false, status: 422, message: "Pick where it was tasted.", fields: { source: "Pick where it was tasted." } });
      expect(await stored(id)).toEqual({ bottle_id: bottle, source: "owned", overall: null });
      expect(await queries.updateTasting(owner, id, { ...edit, source: "bar", bottleId: null })).toEqual({ ok: true, id, bottleId: null });
      expect(await stored(id)).toEqual({ bottle_id: null, source: "bar", overall: "Edited" });
      // And back: null to a number gives a bottle.
      expect(await queries.updateTasting(owner, id, { ...edit, bottleId: bottle })).toMatchObject({ ok: true, bottleId: bottle });
      expect(await stored(id)).toMatchObject({ bottle_id: bottle, source: "owned" });
    });

    it("says gone for another owner's tasting, and changes nothing", async () => {
      const owner = await fx.mkUser();
      const stranger = await fx.mkUser();
      const label = await fx.mkLabel(owner, cats.whiskey, "Patch gone");
      const bottle = await fx.mkBottle(owner, label);
      const id = await owned(owner, label, bottle);
      expect(await queries.updateTasting(stranger, id, { ...edit, bottleId: null, source: "bar" })).toMatchObject({ ok: false, status: 404 });
      expect(await queries.updateTasting(owner, 2_000_000_000, edit)).toMatchObject({ ok: false, status: 404 });
      expect(await stored(id)).toEqual({ bottle_id: bottle, source: "owned", overall: null });
    });
  });
});
