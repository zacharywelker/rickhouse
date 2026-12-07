import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";
import { DEFAULT_FILTERS } from "../filters";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("company and cooperage bottle filters against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let stranger: number;
  let companyA: number;
  let companyB: number;
  let cooperageK: number;
  let bottleL1: number;
  let bottleL2: number;
  let bottleL3: number;
  let bottleL4: number;
  let queryBottles: typeof import("../grid").queryBottles;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    ({ queryBottles } = await import("../grid"));
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    const cat = await fx.mkCategories();
    const stamp = `${owner}-${Date.now()}`;
    const companies = await m.sql<{ id: number }>(
      `INSERT INTO companies (owner_id, name, slug) VALUES ($1, $2, $3), ($1, $4, $5) RETURNING id`,
      owner, `Company A ${stamp}`, `company-a-${stamp}`, `Company B ${stamp}`, `company-b-${stamp}`,
    );
    companyA = companies[0]!.id;
    companyB = companies[1]!.id;
    cooperageK = (await m.sql<{ id: number }>(
      `INSERT INTO cooperages (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
      owner, `Cooperage K ${stamp}`, `cooperage-k-${stamp}`,
    ))[0]!.id;

    const l1 = await fx.mkLabel(owner, cat.whiskey, "L1");
    await m.sql(`UPDATE brands SET company_id = $1 WHERE id = (SELECT brand_id FROM expressions WHERE id = $2)`, companyA, l1);
    bottleL1 = await fx.mkBottle(owner, l1);

    const l2 = await fx.mkLabel(owner, cat.whiskey, "L2", { distillery: "X" });
    await m.sql(`UPDATE distilleries SET company_id = $1 WHERE id IN (SELECT distillery_id FROM expression_distilleries WHERE expression_id = $2)`, companyB, l2);
    bottleL2 = await fx.mkBottle(owner, l2);

    const l3 = await fx.mkLabel(owner, cat.whiskey, "L3", { distillery: "Y" });
    await m.sql(`UPDATE brands SET company_id = $1 WHERE id = (SELECT brand_id FROM expressions WHERE id = $2)`, companyA, l3);
    await m.sql(`UPDATE distilleries SET company_id = $1 WHERE id IN (SELECT distillery_id FROM expression_distilleries WHERE expression_id = $2)`, companyA, l3);
    bottleL3 = await fx.mkBottle(owner, l3);

    const l4 = await fx.mkLabel(owner, cat.whiskey, "L4");
    await m.sql(`UPDATE expressions SET cooperage_id = $1 WHERE id = $2`, cooperageK, l4);
    bottleL4 = await fx.mkBottle(owner, l4);

    const l5 = await fx.mkLabel(owner, cat.whiskey, "L5");
    await fx.mkBottle(owner, l5);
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

  it("matches company A through the brand or distillery and counts a match through both once", async () => {
    const result = await queryBottles({ ...DEFAULT_FILTERS, companyIds: [companyA] }, owner);
    expect(result.total).toBe(2);
    expect(result.rows.map((row) => row.id).sort((a, b) => a - b)).toEqual([bottleL1, bottleL3].sort((a, b) => a - b));
  });

  it("matches company B through the distillery", async () => {
    const result = await queryBottles({ ...DEFAULT_FILTERS, companyIds: [companyB] }, owner);
    expect(result.total).toBe(1);
    expect(result.rows.map((row) => row.id)).toEqual([bottleL2]);
  });

  it("matches either of multiple company ids", async () => {
    const result = await queryBottles({ ...DEFAULT_FILTERS, companyIds: [companyA, companyB] }, owner);
    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.id).sort((a, b) => a - b)).toEqual([bottleL1, bottleL2, bottleL3].sort((a, b) => a - b));
  });

  it("matches the expression's cooperage", async () => {
    const result = await queryBottles({ ...DEFAULT_FILTERS, cooperageIds: [cooperageK] }, owner);
    expect(result.total).toBe(1);
    expect(result.rows.map((row) => row.id)).toEqual([bottleL4]);
  });

  it("matches nothing when another account queries the same entity ids", async () => {
    for (const companyIds of [[companyA], [companyB], [companyA, companyB]]) {
      const result = await queryBottles({ ...DEFAULT_FILTERS, companyIds }, stranger);
      expect(result.total).toBe(0);
      expect(result.rows).toEqual([]);
    }
    const result = await queryBottles({ ...DEFAULT_FILTERS, cooperageIds: [cooperageK] }, stranger);
    expect(result.total).toBe(0);
    expect(result.rows).toEqual([]);
  });
});
