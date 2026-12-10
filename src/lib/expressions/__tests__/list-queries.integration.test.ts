import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";
import { bottles, brands, categories, distilleries, expressionDistilleries, expressionIngredients, expressionReleases, expressions, ingredients, users } from "@/db/schema";
import { DEFAULT_LIST_STATE, type LabelListState } from "../list-types";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("queryLabelList and labelFacets against a real database", () => {
  let db: typeof import("@/db").db;
  let q: typeof import("../list-queries");
  let owner: number;
  let other: number;
  const cat: Record<string, number> = {};
  const mine = { brands: [] as number[], labels: [] as number[], bottles: [] as number[], distilleries: [] as number[], ingredients: [] as number[] };
  let n = 0;
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const B: Record<string, number> = {};
  const labels: Record<string, number> = {};
  let aardvark = 0;
  let extra = 0;

  const mkBrand = async (name: string, ownerId = owner) => {
    const [row] = await db.insert(brands).values({ ownerId, name, slug: slug(`${name}-${ownerId}-${++n}`) }).returning();
    mine.brands.push(row!.id);
    return row!.id;
  };
  const mkLabel = async (brandId: number, name: string, category: string, over: Partial<typeof expressions.$inferInsert> = {}, ownerId = owner) => {
    const [row] = await db
      .insert(expressions)
      .values({ ownerId, brandId, categoryId: cat[category]!, name, slug: slug(`${name}-${brandId}-${++n}`), photoPath: "p.jpg", ...over })
      .returning();
    mine.labels.push(row!.id);
    return row!.id;
  };
  const state = (over: Partial<LabelListState>): LabelListState => ({ ...DEFAULT_LIST_STATE, brandIds: Object.values(B), ...over });
  const page = (over: Partial<LabelListState>) => q.queryLabelList(state(over), owner);

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_labellist_test") throw new Error("These tests require rickhouse_labellist_test");
    process.env.SESSION_SECRET ??= "x".repeat(40);
    q = await import("../list-queries");
    ({ db } = await import("@/db"));
    const accounts = await db.select().from(users).where(inArray(users.username, ["admin", "member"]));
    owner = accounts.find((row) => row.username === "admin")!.id;
    other = accounts.find((row) => row.username === "member")!.id;
    for (const row of await db.select().from(categories)) cat[row.slug] = row.id;

    B.a = await mkBrand("Zq Alpha");
    B.b = await mkBrand("Zq Bravo");
    B.c = await mkBrand("Zq Charlie");
    aardvark = await mkBrand("Zq Aardvark");
    for (let i = 0; i < 5; i++) await mkLabel(aardvark, `D${i}`, "bourbon");
    // 30 + 20 + 10 labels, names sortable within a brand.
    for (let i = 0; i < 30; i++) await mkLabel(B.a!, `A${String(i).padStart(2, "0")}`, i % 2 === 0 ? "bourbon" : "rye", { proof: String(80 + i) });
    for (let i = 0; i < 20; i++) await mkLabel(B.b!, `B${String(i).padStart(2, "0")}`, "single-malt-scotch", { proof: String(90 + i) });
    for (let i = 0; i < 10; i++) await mkLabel(B.c!, `C${String(i).padStart(2, "0")}`, "tequila", { tequilaClass: i % 2 === 0 ? "blanco" : null });

    // Two Scotch subtypes, a fruit liqueur and an aged gin, in a brand of their own (not part of the default state's brands).
    extra = await mkBrand("Zq Extras");
    for (const [name, category] of [["Sx1", "single-malt-scotch"], ["Sx2", "single-malt-scotch"], ["Sx3", "blended-scotch"], ["Sx4", "blended-scotch"]] as const) await mkLabel(extra, name, category);
    labels.liqueur = await mkLabel(extra, "Fruit Liq", "fruit-liqueur", { originCountry: "Italy" });
    labels.months = await mkLabel(extra, "Months Rum", "rum", { isAged: true, ageMonths: 18 });
    labels.derived = await mkLabel(extra, "Range Bourbon", "bourbon", { ageStatement: "6 to 8 years", ageYears: "6", ageYearsSource: "derived" });
    // Origin comes from the linked distillery; pisco's class from its distillery's country, grapes and strength.
    const dist = async (name: string, country: string, state: string | null) => {
      const [d] = await db.insert(distilleries).values({ ownerId: owner, name: `Q ${name}`, slug: slug(`q-${name}-${++n}`), country, state }).returning();
      mine.distilleries.push(d!.id);
      return d!.id;
    };
    const grape = async (name: string) => {
      const [g] = await db.insert(ingredients).values({ ownerId: owner, kind: "distillate", name: `Q ${name}`, family: "grape" }).returning();
      mine.ingredients.push(g!.id);
      return g!.id;
    };
    labels.kentucky = await mkLabel(extra, "Kentucky Bourbon", "bourbon");
    await db.insert(expressionDistilleries).values({ expressionId: labels.kentucky, distilleryId: await dist("Kentucky Distillery", "USA", "Kentucky"), position: 0 });
    labels.peru = await mkLabel(extra, "Peru Pisco", "pisco", { proof: "86" });
    await db.insert(expressionDistilleries).values({ expressionId: labels.peru, distilleryId: await dist("Lima", "Peru", null), position: 0 });
    await db.insert(expressionIngredients).values([{ expressionId: labels.peru, ingredientId: await grape("Quebranta"), position: 0 }, { expressionId: labels.peru, ingredientId: await grape("Torontel"), position: 1 }]);
    labels.chile = await mkLabel(extra, "Chile Pisco", "pisco", { proof: "80" });
    await db.insert(expressionDistilleries).values({ expressionId: labels.chile, distilleryId: await dist("Elqui", "Chile", null), position: 0 });
    labels.gin = await mkLabel(extra, "Old Gin", "gin", { ginStyle: "London Dry", isAgedGin: true });

    // Named labels for the detail cases.
    labels.ranged = await mkLabel(B.a!, "Aa Ranged", "bourbon", { proof: "100", msrp: "50", ageYears: "6" });
    await db.insert(expressionReleases).values([
      { expressionId: labels.ranged, name: "Batch 1", proof: "121.4", position: 0 },
      { expressionId: labels.ranged, name: "Batch 2", proof: "129", msrp: "99.99", position: 1 },
      { expressionId: labels.ranged, name: "Batch 3", position: 2 },
    ]);
    labels.noProof = await mkLabel(B.a!, "Aa NoProof", "bourbon");
    labels.alwaysSingle = await mkLabel(B.a!, "Aa Always Single", "bourbon", { alwaysSingleBarrel: true, proof: "110" });
    labels.statementOnly = await mkLabel(B.a!, "Aa Statement", "bourbon", { ageStatement: "aged 12 years", proof: "90" });
    labels.picked = await mkLabel(B.a!, "Aa Picked", "bourbon", { proof: "95" });
    labels.theirs = await mkLabel(await mkBrand("Zq Other", other), "Theirs", "bourbon", {}, other);
    const bought = await db
      .insert(bottles)
      .values([
        { ownerId: owner, expressionId: labels.picked, isSingleBarrel: true },
        { ownerId: owner, expressionId: labels.picked },
        { ownerId: owner, expressionId: labels.ranged },
      ])
      .returning();
    mine.bottles.push(...bought.map((b) => b.id));
  });

  afterAll(async () => {
    if (!db) return;
    if (mine.bottles.length) await db.delete(bottles).where(inArray(bottles.id, mine.bottles));
    if (mine.labels.length) await db.delete(expressions).where(inArray(expressions.id, mine.labels));
    if (mine.distilleries.length) await db.delete(distilleries).where(inArray(distilleries.id, mine.distilleries));
    if (mine.ingredients.length) await db.delete(ingredients).where(inArray(ingredients.id, mine.ingredients));
    if (mine.brands.length) await db.delete(brands).where(inArray(brands.id, mine.brands));
  });

  it("orders brand A–Z then label name, 50 to a page, with each group's filtered total", async () => {
    const p = await page({});
    expect(p.total).toBe(65);
    expect(p.rows).toHaveLength(50);
    expect(p.rows[0]!.name).toBe("A00");
    expect(p.rows.map((r) => r.brand).slice(0, 3)).toEqual(["Zq Alpha", "Zq Alpha", "Zq Alpha"]);
    expect(p.groups.map((g) => [g.name, g.total, g.continued])).toEqual([["Zq Alpha", 35, false], ["Zq Bravo", 20, false]]);
    expect(p.rows.every((r) => r.groupKey === `brand:${r.brandId}`)).toBe(true);
    expect(p.pageCount).toBe(2);
  });

  it("marks only a first group that began on the previous page as continued, including an exact boundary", async () => {
    const two = await page({ pageSize: 25, page: 2 });
    expect(two.groups.map((g) => [g.name, g.continued])).toEqual([["Zq Alpha", true], ["Zq Bravo", false]]);
    const exact = await page({ pageSize: 25, page: 3, brandIds: [B.a!, B.b!] });
    // 34 + 20 = 54 labels: page 3 holds the last 4 of Bravo, which began on page 2.
    expect(exact.groups.map((g) => [g.name, g.continued])).toEqual([["Zq Bravo", true]]);
    // 5 Aardvark + 20 Bravo fill page 1 exactly, so Charlie starts page 2 and is not "continued".
    const boundary = await page({ pageSize: 25, page: 2, brandIds: [aardvark, B.b!, B.c!] });
    expect(boundary.groups.map((g) => [g.name, g.continued])).toEqual([["Zq Charlie", false]]);
    expect((await page({ pageSize: 25, page: 1, brandIds: [aardvark, B.b!, B.c!] })).groups.map((g) => g.name)).toEqual(["Zq Aardvark", "Zq Bravo"]);
  });

  it("sorts by the top of the proof range when descending and the bottom when ascending, nulls last", async () => {
    const desc = await page({ group: "none", sort: "proof", desc: true, brandIds: [B.a!] });
    expect(desc.rows[0]!.name).toBe("Aa Ranged");
    expect(desc.rows.at(-1)!.proofText).toBeNull();
    const asc = await page({ group: "none", sort: "proof", desc: false, brandIds: [B.a!] });
    expect(asc.rows[0]!.name).toBe("A00");
    expect(asc.rows.at(-1)!.proofText).toBeNull();
  });

  it("shows ranges, letting a blank vintage inherit, and counts vintages", async () => {
    const p = await page({ brandIds: [B.a!], pageSize: 100 });
    const ranged = p.rows.find((r) => r.id === labels.ranged)!;
    expect(ranged.proofText).toBe("100–129");
    expect(ranged.msrp).toEqual({ min: 50, max: 99.99 });
    expect(ranged.vintageCount).toBe(3);
    expect(p.rows.find((r) => r.id === labels.noProof)!.proofText).toBeNull();
  });

  it("counts only this owner's bottles, and Single Barrel only from this owner's bottles", async () => {
    const p = await page({ brandIds: [B.a!], pageSize: 100 });
    const picked = p.rows.find((r) => r.id === labels.picked)!;
    expect(picked.bottleCount).toBe(2);
    expect(picked.details.facts).toContain("Single Barrel");
    expect(p.rows.find((r) => r.id === labels.ranged)!.details.facts).not.toContain("Single Barrel");
    const byBottles = await page({ group: "none", sort: "bottles", desc: true, brandIds: [B.a!] });
    expect(byBottles.rows[0]!.id).toBe(labels.picked);
  });

  it("groups every Scotch subtype under one Scotch Whisky heading and lists it once as a filter", async () => {
    const p = await page({ group: "category", brandIds: [extra], pageSize: 100 });
    const scotch = p.groups.filter((g) => g.name === "Scotch Whisky");
    expect(scotch).toHaveLength(1);
    expect(scotch[0]!.total).toBe(4);
    expect(new Set(p.groups.map((g) => g.key)).size).toBe(p.groups.length);
    const facets = await q.labelFacets(owner);
    const entries = facets.categories.filter((c) => c.category.name === "Scotch Whisky");
    expect(entries).toHaveLength(1);
    expect(entries[0]!.ids).toHaveLength(2);
    expect(entries[0]!.count).toBeGreaterThanOrEqual(24);
    // Filtering by that entry's ids finds both subtypes.
    expect((await page({ categoryIds: entries[0]!.ids, brandIds: [extra] })).total).toBe(4);
  });

  it("shows flavor and origin for a fruit liqueur, and Aged for an aged gin", async () => {
    const p = await page({ brandIds: [extra], pageSize: 100 });
    expect(p.rows.find((r) => r.id === labels.liqueur)!.details.origin).toBe("Italy");
    expect(p.rows.find((r) => r.id === labels.gin)!.details.facts).toEqual(["London Dry", "Aged"]);
  });

  it("takes the origin from the linked distillery, and a pisco's class from its country, grapes and strength", async () => {
    const p = await page({ brandIds: [extra], pageSize: 100 });
    expect(p.rows.find((r) => r.id === labels.kentucky)!.details.origin).toBe("Kentucky");
    expect(p.rows.find((r) => r.id === labels.peru)!.details).toEqual({ facts: ["Acholado"], origin: "Peru" });
    expect(p.rows.find((r) => r.id === labels.chile)!.details).toEqual({ facts: ["Reservado"], origin: "Chile" });
    // An explicit label origin (liqueur, amaro) still wins over a distillery.
    expect(p.rows.find((r) => r.id === labels.liqueur)!.details.origin).toBe("Italy");
  });

  it("keeps an age recorded in months, and a statement's range over the years derived from it", async () => {
    const p = await page({ brandIds: [extra], pageSize: 100 });
    expect(p.rows.find((r) => r.id === labels.months)!.details.facts).toContain("18m");
    expect(p.rows.find((r) => r.id === labels.derived)!.details.facts).toContain("6–8 Yrs");
  });

  it("groups by category in family order and sorts by category then details", async () => {
    const byCat = await page({ group: "category", pageSize: 100 });
    const names = byCat.groups.map((g) => g.name);
    expect(names).toEqual(["Bourbon", "Rye", "Scotch Whisky", "Tequila"]);
    const byDetails = await page({ group: "none", sort: "details", pageSize: 100 });
    expect(byDetails.rows[0]!.category.name).toBe("Bourbon");
  });

  it("filters Incomplete: any, and one kind", async () => {
    const any = await page({ incomplete: "any", pageSize: 250 });
    expect(any.total).toBeGreaterThan(0);
    expect(any.rows.every((r) => r.gaps.length > 0)).toBe(true);
    const fact = await page({ incomplete: ["fact"], pageSize: 250, brandIds: [B.c!] });
    expect(fact.total).toBe(5);
    const photo = await page({ incomplete: ["photo"], pageSize: 250 });
    expect(photo.total).toBe(0);
    expect(any.gapCounts.fact).toBeGreaterThanOrEqual(5);
  });

  it("combines search, category and brand", async () => {
    const p = await page({ q: "Ranged", categoryIds: [cat.bourbon!] });
    expect(p.rows.map((r) => r.id)).toEqual([labels.ranged]);
    expect((await page({ categoryIds: [cat.tequila!], brandIds: [B.a!] })).total).toBe(0);
  });

  it("clamps a page past the end, and an empty result is page 1 of 1", async () => {
    const past = await page({ page: 99 });
    expect(past.page).toBe(past.pageCount);
    expect(past.rows.length).toBeGreaterThan(0);
    const none = await page({ q: "zzzzzz-no-such-label" });
    expect(none).toMatchObject({ rows: [], total: 0, pageCount: 1, page: 1 });
  });

  it("shows Single Barrel for a label that is always single barrel, with no bottle needed", async () => {
    const p = await page({ brandIds: [B.a!], pageSize: 100 });
    expect(p.rows.find((r) => r.id === labels.alwaysSingle)!.details.facts).toContain("Single Barrel");
  });

  it("shows an age statement in Details when the label has no age in years", async () => {
    const p = await page({ brandIds: [B.a!], pageSize: 100 });
    expect(p.rows.find((r) => r.id === labels.statementOnly)!.details.facts).toContain("Aged 12 Years");
  });

  it("builds the jump rail: brand letters, proof ticks that land on the right row, and none for Details", async () => {
    const letters = await page({ pageSize: 25 });
    expect(letters.rail.caption).toBe("Brand");
    expect(letters.rail.items.map((r) => r.label)).toEqual(["Z"]);
    const byDetails = await page({ group: "none", sort: "details" });
    expect(byDetails.rail).toEqual({ caption: null, items: [] });
    const asc = await page({ group: "none", sort: "proof", brandIds: [B.a!, B.b!], pageSize: 100 });
    expect(asc.rail.caption).toBe("Proof");
    const byId = new Map(asc.rows.map((r, i) => [r.id, i]));
    for (const tick of asc.rail.items) {
      const i = byId.get(tick.rowId!)!;
      expect(Number(asc.rows[i]!.proofText!.split("–")[0])).toBeGreaterThanOrEqual(Number(tick.label));
      if (i > 0 && asc.rows[i - 1]!.proofText !== null) expect(Number(asc.rows[i - 1]!.proofText!.split("–")[0])).toBeLessThan(Number(tick.label));
    }
    const desc = await page({ group: "none", sort: "proof", desc: true, brandIds: [B.a!, B.b!], pageSize: 100 });
    expect(Number(desc.rail.items[0]!.label)).toBeGreaterThan(Number(desc.rail.items.at(-1)!.label));
  });

  it("never shows another owner's labels, and facets count each category and brand once", async () => {
    const all = await page({ brandIds: [], pageSize: 250 });
    expect(all.rows.some((r) => r.id === labels.theirs)).toBe(false);
    const facets = await q.labelFacets(owner);
    const brandsByName = Object.fromEntries(facets.brands.map((b) => [b.name, b.count]));
    expect(brandsByName["Zq Alpha"]).toBe(35);
    expect(brandsByName["Zq Other"]).toBeUndefined();
    const bourbon = facets.categories.find((c) => c.category.slug === "bourbon")!;
    expect(bourbon.count).toBeGreaterThanOrEqual(18);
    const ranks = facets.categories.map((c) => c.category.name);
    expect(ranks.indexOf("Bourbon")).toBeLessThan(ranks.indexOf("Tequila"));
  });
});
