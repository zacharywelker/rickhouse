import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("company and cooperage lookups against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let stranger: number;
  let parent: { id: number; name: string };
  let company: { id: number; name: string; slug: string };
  let emptyCompany: { id: number; name: string; slug: string };
  let cooperage: { id: number; name: string; slug: string };
  let brandSlugs: string[];
  let distillerySlugs: string[];
  let getCompany: typeof import("../queries").getCompany;
  let getCooperage: typeof import("../queries").getCooperage;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    ({ getCompany, getCooperage } = await import("../queries"));
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    const cat = await fx.mkCategories();
    const stamp = `${owner}-${Date.now()}`;

    parent = (await m.sql<{ id: number; name: string }>(
      `INSERT INTO companies (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id, name`,
      owner, `Parent P ${stamp}`, `parent-p-${stamp}`,
    ))[0]!;
    company = (await m.sql<{ id: number; name: string; slug: string }>(
      `INSERT INTO companies (owner_id, name, slug, parent_id, city, state, country, website, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, name, slug`,
      owner, `Company C ${stamp}`, `company-c-${stamp}`, parent.id,
      "Louisville", "Kentucky", "USA", "https://example.test", "Company notes",
    ))[0]!;
    emptyCompany = (await m.sql<{ id: number; name: string; slug: string }>(
      `INSERT INTO companies (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id, name, slug`,
      owner, `Empty E ${stamp}`, `empty-e-${stamp}`,
    ))[0]!;
    cooperage = (await m.sql<{ id: number; name: string; slug: string }>(
      `INSERT INTO cooperages (owner_id, name, slug, notes) VALUES ($1, $2, $3, $4) RETURNING id, name, slug`,
      owner, `Cooperage K ${stamp}`, `cooperage-k-${stamp}`, "Cooperage notes",
    ))[0]!;

    brandSlugs = [];
    for (const name of ["Z brand", "A brand"]) {
      const label = await fx.mkLabel(owner, cat.whiskey, name);
      const [brand] = await m.sql<{ slug: string }>(
        `UPDATE brands SET company_id = $1 WHERE id = (SELECT brand_id FROM expressions WHERE id = $2) RETURNING slug`,
        company.id, label,
      );
      brandSlugs.push(brand!.slug);
    }
    const label = await fx.mkLabel(owner, cat.whiskey, "Distillery label", { distillery: "D" });
    const distilleries = await m.sql<{ slug: string }>(
      `UPDATE distilleries SET company_id = $1 WHERE id IN
       (SELECT distillery_id FROM expression_distilleries WHERE expression_id = $2) RETURNING slug`,
      company.id, label,
    );
    distillerySlugs = distilleries.map((row) => row.slug);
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

  it("returns the company, parent, location and related brands and distilleries", async () => {
    const row = await getCompany(company.slug, owner);
    expect(row).toMatchObject({
      ...company,
      parent: parent.name,
      city: "Louisville",
      state: "Kentucky",
      country: "USA",
      website: "https://example.test",
      notes: "Company notes",
    });
    expect(row!.brands.map((brand) => brand.slug).sort()).toEqual([...brandSlugs].sort());
    expect(row!.distilleries.map((distillery) => distillery.slug).sort()).toEqual([...distillerySlugs].sort());
    expect(row!.brands.map((brand) => brand.name)).toEqual(["B A brand", "B Z brand"]);
    expect(row!.distilleries).toHaveLength(1);
  });

  it("returns empty related lists for a company with no brands or distilleries", async () => {
    expect(await getCompany(emptyCompany.slug, owner)).toEqual({
      ...emptyCompany,
      parent: null,
      city: null,
      state: null,
      country: null,
      website: null,
      notes: null,
      brands: [],
      distilleries: [],
    });
  });

  it("does not return another account's company", async () => {
    expect(await getCompany(company.slug, stranger)).toBeNull();
  });

  it("returns null for a missing company slug", async () => {
    expect(await getCompany("no-such-slug", owner)).toBeNull();
  });

  it("returns the owner's cooperage", async () => {
    // A cooperage has a place now (city, state, country); this one has none.
    expect(await getCooperage(cooperage.slug, owner)).toEqual({ ...cooperage, city: null, state: null, country: null, notes: "Cooperage notes" });
  });

  it("does not return another account's cooperage", async () => {
    expect(await getCooperage(cooperage.slug, stranger)).toBeNull();
  });
});
