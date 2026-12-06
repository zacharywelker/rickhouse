import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";
import { DEFAULT_FILTERS } from "@/lib/bottles/filters";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("entity bottle counts against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let brandX: number;
  let brandY: number;
  let store: number;
  let emptyCompany: number;
  let entityBottleCounts: typeof import("../counts").entityBottleCounts;
  let summariseBottles: typeof import("@/lib/bottles/grid").summariseBottles;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    ({ entityBottleCounts } = await import("../counts"));
    ({ summariseBottles } = await import("@/lib/bottles/grid"));
    owner = await fx.mkUser();
    const cat = await fx.mkCategories();
    const stamp = `${owner}-${Date.now()}`;

    const label1 = await fx.mkLabel(owner, cat.whiskey, "X1");
    brandX = (await m.sql<{ brand_id: number }>(
      `SELECT brand_id FROM expressions WHERE id = $1`, label1,
    ))[0]!.brand_id;
    const label2 = await fx.mkLabel(owner, cat.whiskey, "X2");
    await m.sql(`UPDATE expressions SET brand_id = $1 WHERE id = $2`, brandX, label2);
    const bottle = await fx.mkBottle(owner, label1);
    await fx.mkBottle(owner, label2);

    const label3 = await fx.mkLabel(owner, cat.whiskey, "Y");
    brandY = (await m.sql<{ brand_id: number }>(
      `SELECT brand_id FROM expressions WHERE id = $1`, label3,
    ))[0]!.brand_id;

    store = (await m.sql<{ id: number }>(
      `INSERT INTO stores (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
      owner, `Store S ${stamp}`, `store-s-${stamp}`,
    ))[0]!.id;
    await m.sql(`UPDATE bottles SET store_id = $1 WHERE id = $2`, store, bottle);
    emptyCompany = (await m.sql<{ id: number }>(
      `INSERT INTO companies (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
      owner, `Empty Company ${stamp}`, `empty-company-${stamp}`,
    ))[0]!.id;
  });

  afterAll(async () => {
    if (m) {
      try {
        await fx.cleanup();
      } finally {
        await m.end();
      }
    }
  });

  it("counts both brand labels and includes a brand with no bottles", async () => {
    const counts = await entityBottleCounts("brands", [brandX, brandY], owner);
    expect(counts).toEqual(new Map([[brandX, 2], [brandY, 0]]));
    for (const id of [brandX, brandY]) {
      expect(counts.get(id)).toBe((await summariseBottles({ ...DEFAULT_FILTERS, brandIds: [id] }, owner)).count);
    }
  });

  it("counts the store's bottle", async () => {
    expect(await entityBottleCounts("stores", [store], owner)).toEqual(new Map([[store, 1]]));
  });

  it("includes a company with no brands with zero bottles", async () => {
    expect(await entityBottleCounts("companies", [emptyCompany], owner)).toEqual(new Map([[emptyCompany, 0]]));
  });

  it("includes a nonexistent id with zero bottles", async () => {
    expect(await entityBottleCounts("brands", [-1], owner)).toEqual(new Map([[-1, 0]]));
  });

  it("counts every id when there are more than one batch of them", async () => {
    // Nine ids, with the real brands in the second and third batches: none may be dropped or misplaced by the batching.
    const ids = [-1, -2, -3, -4, -5, brandX, -6, -7, brandY];
    const counts = await entityBottleCounts("brands", ids, owner);
    expect(counts.size).toBe(ids.length);
    expect(counts.get(brandX)).toBe(2);
    expect(counts.get(brandY)).toBe(0);
    expect([...counts.keys()]).toEqual(ids);
  });

  it("returns an empty map for no ids", async () => {
    expect(await entityBottleCounts("brands", [], owner)).toEqual(new Map());
  });
});
