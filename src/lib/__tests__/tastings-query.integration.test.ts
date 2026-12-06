import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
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
      nose: "Orange blossom", palate: "Toasted pecan", finish: "Lingering pepper", overall: "Velvet evening", thumbPath: null,
      bottleIsOpen: true, fillPct: 60, dateOpened: "2026-11-02",
      provenance: { singleBarrel: true, privateSelection: true, pickName: "Journal Pick", pickedBy: "Journal Club", barrelNumber: "42", vintage: "Winter Batch", batch: "J1", releaseYear: 2025 },
    });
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
