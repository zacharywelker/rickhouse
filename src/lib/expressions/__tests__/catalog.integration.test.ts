import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("the label Add bottle reads back, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let label: number;
  let loadCatalogLabel: typeof import("../catalog").loadCatalogLabel;

  beforeAll(async () => {
    m = await connect();
    const [current] = await m.sql<{ db: string }>(`SELECT current_database() AS db`);
    expect(current!.db).toContain("test");
    fx = fixtures(m);
    const cat = await fx.mkCategories();
    owner = await fx.mkUser();
    loadCatalogLabel = (await import("../catalog")).loadCatalogLabel;
    label = await fx.mkLabel(owner, cat.whiskey, `Catalog ${Math.random()}`);
    const kinds: Array<{ name: string | null; secret: boolean; generic: boolean; grains: Array<[string, number]>; inferred: boolean }> = [
      { name: null, secret: false, generic: false, grains: [["Corn", 75], ["Rye", 25]], inferred: true },
      { name: "Secret With Grains", secret: true, generic: false, grains: [["Corn", 80], ["Rye", 20]], inferred: true },
      { name: "Secret Bare", secret: true, generic: false, grains: [], inferred: true },
      { name: "Generic Style", secret: false, generic: true, grains: [], inferred: false },
    ];
    for (const [position, k] of kinds.entries()) {
      const [mb] = await m.sql<{ id: number }>(`INSERT INTO mashbills (owner_id, name, is_secret, is_generic) VALUES ($1, $2::text, $3, $4) RETURNING id`, owner, k.name, k.secret, k.generic);
      // One statement: the database checks that a recipe adds up to 100.
      if (k.grains.length > 0) await m.sql(`INSERT INTO mashbill_grains (mashbill_id, grain, percent, position) SELECT $1, g.grain, g.percent, g.position FROM json_to_recordset($2::text::json) AS g(grain text, percent numeric, position int)`, mb!.id, JSON.stringify(k.grains.map(([grain, percent], position) => ({ grain, percent, position }))));
      await m.sql(`INSERT INTO expression_mashbills (expression_id, mashbill_id, position, is_inferred) VALUES ($1, $2, $3, $4)`, label, mb!.id, position, k.inferred);
    }
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("names each mashbill as the page does, and carries its inferred mark", async () => {
    const loaded = await loadCatalogLabel(label, owner);
    expect(loaded!.mashbills).toEqual([
      { name: "75% Corn · 25% Rye", inferred: true },
      { name: "Secret With Grains", inferred: true },
      { name: "Secret Bare", inferred: true },
      { name: "Generic Style", inferred: false },
    ]);
  });
});
