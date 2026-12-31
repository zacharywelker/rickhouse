import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq, inArray, sql } from "drizzle-orm";
import { bottles, brands, categories, expressionMashbills, expressions, mashbillGrains, mashbills, users } from "@/db/schema";
import { DEFAULT_FILTERS } from "@/lib/bottles/filters";
import { DEFAULT_LIST_STATE } from "@/lib/expressions/list-types";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const currentUser = vi.hoisted(() => ({ id: 0 }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: currentUser.id }) }));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("the mashbill style filter against a real database", () => {
  let db: typeof import("@/db").db;
  let queryBottles: typeof import("@/lib/bottles/grid").queryBottles;
  let queryLabelList: typeof import("@/lib/expressions/list-queries").queryLabelList;
  let facets: typeof import("../filter-query").styleFacets;
  let owner: number;
  let stranger: number;
  const userIds: number[] = [];
  const L: Record<string, number> = {};
  const B: Record<string, number> = {};
  let seq = 0;

  const mkUser = async () => {
    const name = `ms-filter-${process.pid}-${Date.now()}-${++seq}`;
    const [row] = await db.insert(users).values({ name, email: `${name}@example.test`, username: name }).returning({ id: users.id });
    userIds.push(row!.id);
    return row!.id;
  };
  /** A mashbill with its grains in one transaction (the sum trigger is deferred). */
  const mkMashbill = async (ownerId: number, family: string | null, level: string | null, picked = true, grains: Array<[string, string]> = []) =>
    db.transaction(async (tx) => {
      const [m] = await tx.insert(mashbills).values({ ownerId, styleFamily: family, styleLevel: level, stylePicked: picked }).returning({ id: mashbills.id });
      if (grains.length > 0) await tx.insert(mashbillGrains).values(grains.map(([grain, percent], position) => ({ mashbillId: m!.id, grain, percent, position })));
      return m!.id;
    });
  const mkLabel = async (ownerId: number, brandId: number, categoryId: number, key: string, mashbillIds: number[]) => {
    const [e] = await db.insert(expressions).values({ ownerId, brandId, categoryId, name: key, slug: `${key}-${ownerId}-${++seq}`, photoPath: "p.jpg" }).returning({ id: expressions.id });
    if (mashbillIds.length > 0) await db.insert(expressionMashbills).values(mashbillIds.map((mashbillId, position) => ({ expressionId: e!.id, mashbillId, position })));
    const [b] = await db.insert(bottles).values({ ownerId, expressionId: e!.id }).returning({ id: bottles.id });
    return { label: e!.id, bottle: b!.id };
  };

  const bottleIds = async (styles: string[], over: Partial<typeof DEFAULT_FILTERS> = {}) =>
    (await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles, ...over }, owner)).rows.map((r) => r.id).sort((a, b) => a - b);
  const want = (...keys: string[]) => keys.map((k) => B[k]!).sort((a, b) => a - b);
  const labelIds = async (styles: string[]) =>
    (await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles }, owner)).rows.map((r) => r.id).sort((a, b) => a - b);
  const wantLabels = (...keys: string[]) => keys.map((k) => L[k]!).sort((a, b) => a - b);

  beforeAll(async () => {
    process.env.SESSION_SECRET ??= "x".repeat(40);
    ({ db } = await import("@/db"));
    const [{ name }] = (await db.execute(sql`select current_database() as name`)) as unknown as [{ name: string }];
    if (!name.includes("test")) throw new Error(`Connected to ${name}, which is not a test database`);
    ({ queryBottles } = await import("@/lib/bottles/grid"));
    ({ queryLabelList } = await import("@/lib/expressions/list-queries"));
    ({ styleFacets: facets } = await import("../filter-query"));

    owner = await mkUser();
    stranger = await mkUser();
    currentUser.id = owner;
    const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
    const brandOf = async (ownerId: number) => (await db.insert(brands).values({ ownerId, name: `Zm Brand ${ownerId}`, slug: `zm-brand-${ownerId}-${++seq}` }).returning({ id: brands.id }))[0]!.id;
    const brand = await brandOf(owner);
    const otherBrand = await brandOf(stranger);

    const wMedium = await mkMashbill(owner, "wheated-bourbon", "medium-wheat");
    const wHigh = await mkMashbill(owner, "wheated-bourbon", "high-wheat");
    const wOnly = await mkMashbill(owner, "wheated-bourbon", null);
    const wTrad = await mkMashbill(owner, "wheated-bourbon", "traditional-wheat");
    const rHigh = await mkMashbill(owner, "rye-recipe-bourbon", "high-rye");
    const rMed1 = await mkMashbill(owner, "rye-recipe-bourbon", "medium-rye");
    const rMed2 = await mkMashbill(owner, "rye-recipe-bourbon", "medium-rye");
    const unknown = await mkMashbill(owner, "unknown", null);
    const notCalculated = await mkMashbill(owner, null, null);
    // Picked by hand as high wheat although the grains say corn.
    const handPicked = await mkMashbill(owner, "wheated-bourbon", "high-wheat", true, [["corn", "100"]]);
    const corn = await mkMashbill(owner, "corn", null);

    const make = async (key: string, ...ms: number[]) => {
      const made = await mkLabel(owner, brand, cat!.id, key, ms);
      L[key] = made.label;
      B[key] = made.bottle;
    };
    await make("medium", wMedium);
    await make("wheatFamilyOnly", wOnly);
    await make("high", wHigh);
    await make("rye", rHigh);
    await make("blend", wTrad, rMed1);
    await make("unknown", unknown);
    await make("notCalculated", notCalculated);
    await make("noMashbill");
    await make("hand", handPicked);
    await make("twoMedRye", rMed1, rMed2);
    await make("corn", corn);
    const theirs = await mkLabel(stranger, otherBrand, cat!.id, "theirs", [await mkMashbill(stranger, "wheated-bourbon", "medium-wheat"), await mkMashbill(stranger, "corn", null)]);
    L.theirs = theirs.label;
  });

  afterAll(async () => {
    if (!db || userIds.length === 0) return;
    // Cascades take the brands, labels, bottles and mashbills.
    await db.delete(users).where(inArray(users.id, userIds));
  });

  it("a family matches its styles and a family-only mashbill", async () => {
    expect(await bottleIds(["wheated-bourbon"])).toEqual(want("medium", "wheatFamilyOnly", "high", "blend", "hand"));
    expect(await labelIds(["wheated-bourbon"])).toEqual(wantLabels("medium", "wheatFamilyOnly", "high", "blend", "hand"));
  });

  it("a style matches only itself, not its family-only sibling or other styles", async () => {
    expect(await bottleIds(["wheated-bourbon/medium-wheat"])).toEqual(want("medium"));
    expect(await labelIds(["wheated-bourbon/medium-wheat"])).toEqual(wantLabels("medium"));
  });

  it("two tokens match either", async () => {
    expect(await bottleIds(["wheated-bourbon/medium-wheat", "rye-recipe-bourbon/high-rye"])).toEqual(want("medium", "rye"));
    expect(await labelIds(["wheated-bourbon/medium-wheat", "corn"])).toEqual(wantLabels("medium", "corn"));
  });

  it("a blend of a wheated and a rye mashbill comes back once for either family and once for both", async () => {
    for (const styles of [["wheated-bourbon/traditional-wheat"], ["rye-recipe-bourbon"], ["wheated-bourbon", "rye-recipe-bourbon"]]) {
      const result = await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles }, owner);
      expect(result.rows.filter((r) => r.id === B.blend)).toHaveLength(1);
      expect(result.total).toBe(result.rows.length);
      const labels = await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles }, owner);
      expect(labels.rows.filter((r) => r.id === L.blend)).toHaveLength(1);
      expect(labels.total).toBe(labels.rows.length);
    }
  });

  it("unknown matches a linked mashbill that is unknown or not calculated, not a label with no mashbill", async () => {
    expect(await bottleIds(["unknown"])).toEqual(want("unknown", "notCalculated"));
    expect(await labelIds(["unknown"])).toEqual(wantLabels("unknown", "notCalculated"));
  });

  it("matches a hand pick by the pick, not by its grains", async () => {
    expect(await bottleIds(["wheated-bourbon/high-wheat"])).toEqual(want("high", "hand"));
    expect(await bottleIds(["corn"])).toEqual(want("corn"));
  });

  it("holds together with the Mashbill filter and the Category filter", async () => {
    const mashbillOfHigh = (await db.select({ id: expressionMashbills.mashbillId }).from(expressionMashbills).where(eq(expressionMashbills.expressionId, L.high!)))[0]!.id;
    expect(await bottleIds(["wheated-bourbon"], { mashbillIds: [mashbillOfHigh] })).toEqual(want("high"));
    expect(await bottleIds(["corn"], { mashbillIds: [mashbillOfHigh] })).toEqual([]);
    const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
    expect(await bottleIds(["corn"], { categoryIds: [cat!.id] })).toEqual(want("corn"));
    expect(await bottleIds(["corn"], { categoryIds: [-1] })).toEqual([]);
    const listed = await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles: ["corn"], categoryIds: [-1] }, owner);
    expect(listed.rows).toEqual([]);
  });

  it("never matches the other account's labels", async () => {
    expect(await bottleIds(["corn"])).not.toContain(L.theirs);
    expect((await labelIds(["wheated-bourbon", "corn"])).includes(L.theirs!)).toBe(false);
  });

  it("an empty selection filters nothing", async () => {
    expect((await bottleIds([])).length).toBe(Object.keys(B).length);
  });

  it("counts labels once per family and per style, with unknown last", async () => {
    const got = await facets(owner);
    const count = (token: string) => got.find((f) => f.token === token)?.count;
    expect(count("wheated-bourbon")).toBe(5);
    expect(count("wheated-bourbon/medium-wheat")).toBe(1);
    expect(count("wheated-bourbon/high-wheat")).toBe(2);
    expect(count("wheated-bourbon/traditional-wheat")).toBe(1);
    // A label with two Medium rye mashbills is counted once; the blend adds one more.
    expect(count("rye-recipe-bourbon")).toBe(3);
    expect(count("rye-recipe-bourbon/medium-rye")).toBe(2);
    expect(count("rye-recipe-bourbon/high-rye")).toBe(1);
    expect(count("corn")).toBe(1);
    expect(count("unknown")).toBe(2);
    expect(got.at(-1)!.token).toBe("unknown");
    // Catalog order: a family comes before its styles, and families before later families.
    const tokens = got.map((f) => f.token);
    expect(tokens.indexOf("wheated-bourbon")).toBeLessThan(tokens.indexOf("wheated-bourbon/medium-wheat"));
    expect(tokens.indexOf("wheated-bourbon/high-wheat")).toBeLessThan(tokens.indexOf("rye-recipe-bourbon"));
    expect(tokens.indexOf("rye-recipe-bourbon/high-rye")).toBeLessThan(tokens.indexOf("corn"));
    // Absent families are absent.
    expect(count("pot-still")).toBeUndefined();
  });

  it("counts the other account's labels only for them", async () => {
    const theirs = await facets(stranger);
    expect(theirs.map((f) => [f.token, f.count])).toEqual([["wheated-bourbon", 1], ["wheated-bourbon/medium-wheat", 1], ["corn", 1]]);
  });

  it("narrows GET /api/v1/bottles with no route change", async () => {
    const { GET } = await import("@/app/api/v1/bottles/route");
    const get = async (query: string) => {
      const res = await GET(new NextRequest(`https://rickhouse.example.com/api/v1/bottles?pageSize=100&${query}`));
      return ((await res.json()) as { bottles: Array<{ id: number }> }).bottles.map((b) => b.id).sort((a, b) => a - b);
    };
    expect(await get("style=wheated-bourbon/medium-wheat")).toEqual(want("medium"));
    expect(await get("style=nope")).toHaveLength(Object.keys(B).length);
  });
});
