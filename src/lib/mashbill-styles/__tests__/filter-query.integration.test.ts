import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq, inArray, isNull, sql } from "drizzle-orm";
import { bottles, brands, categories, expressionMashbills, expressions, mashbillGrains, mashbills, users } from "@/db/schema";
import { DEFAULT_FILTERS } from "@/lib/bottles/filters";
import { STYLE_TOKEN_ORDER } from "../filter";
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
  let catA = 0;
  let catB = 0;
  let theirBottle = 0;
  let ownerBrand = 0;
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

  const drop = async (labelIds: number[]) => {
    await db.delete(bottles).where(inArray(bottles.expressionId, labelIds));
    await db.delete(expressions).where(inArray(expressions.id, labelIds));
  };

  /** Every pick on both pages: the complete set of ids and the total, never a subset. */
  const expectBoth = async (styles: string[], keys: string[], over: { categoryIds?: number[]; mashbillIds?: number[] } = {}) => {
    const bottlePage = await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles, ...over }, owner);
    expect(bottlePage.rows.map((r) => r.id).sort((x, y) => x - y), `bottles for ${styles}`).toEqual(keys.map((k) => B[k]!).sort((x, y) => x - y));
    expect(bottlePage.total).toBe(keys.length);
    const labelPage = await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles, categoryIds: over.categoryIds ?? [] }, owner);
    if (over.mashbillIds === undefined) {
      expect(labelPage.rows.map((r) => r.id).sort((x, y) => x - y), `labels for ${styles}`).toEqual(keys.map((k) => L[k]!).sort((x, y) => x - y));
      expect(labelPage.total).toBe(keys.length);
    }
  };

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
    // Two separate top-level categories, so a category filter keeps one and drops the other.
    const tops = await db.select({ id: categories.id }).from(categories).where(isNull(categories.parentId)).limit(2);
    catA = tops[0]!.id;
    catB = tops[1]!.id;
    const brandOf = async (ownerId: number) => (await db.insert(brands).values({ ownerId, name: `Zm Brand ${ownerId}`, slug: `zm-brand-${ownerId}-${++seq}` }).returning({ id: brands.id }))[0]!.id;
    const brand = await brandOf(owner);
    ownerBrand = brand;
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

    // Stored pairs readAssignment does not accept: all of them count as Unknown.
    const bogusFamily = await mkMashbill(owner, "zz-not-a-family", null);
    const bogusStyle = await mkMashbill(owner, "wheated-bourbon", "zz-not-a-style");
    const styleOnPlainFamily = await mkMashbill(owner, "corn", "high-wheat");

    const inB = new Set(["high", "hand", "corn"]);
    const make = async (key: string, ...ms: number[]) => {
      const made = await mkLabel(owner, brand, inB.has(key) ? catB : catA, key, ms);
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
    await make("bogusFamily", bogusFamily);
    await make("bogusStyle", bogusStyle);
    await make("cornWithStyle", styleOnPlainFamily);
    const theirs = await mkLabel(stranger, otherBrand, catA, "theirs", [await mkMashbill(stranger, "wheated-bourbon", "medium-wheat"), await mkMashbill(stranger, "corn", null)]);
    L.theirs = theirs.label;
    theirBottle = theirs.bottle;
  });

  afterAll(async () => {
    if (!db || userIds.length === 0) return;
    // Cascades take the brands, labels, bottles and mashbills.
    await db.delete(users).where(inArray(users.id, userIds));
  });

  it("a family matches its styles and a family-only mashbill, not a stored style it does not have", async () => {
    await expectBoth(["wheated-bourbon"], ["medium", "wheatFamilyOnly", "high", "blend", "hand"]);
    await expectBoth(["corn"], ["corn"]);
  });

  it("a style matches only itself, not its family-only sibling or other styles", async () => {
    await expectBoth(["wheated-bourbon/medium-wheat"], ["medium"]);
    await expectBoth(["wheated-bourbon/high-wheat"], ["high", "hand"]);
  });

  it("none matches the family's mashbills with no style, and only those", async () => {
    await expectBoth(["wheated-bourbon/none"], ["wheatFamilyOnly"]);
    await expectBoth(["rye-recipe-bourbon/none"], []);
  });

  it("unticking one style of a ticked family (the remaining tokens) still finds the unstyled mashbills", async () => {
    await expectBoth(["wheated-bourbon/traditional-wheat", "wheated-bourbon/high-wheat", "wheated-bourbon/none"], ["wheatFamilyOnly", "high", "hand", "blend"]);
  });

  it("two tokens match either", async () => {
    await expectBoth(["wheated-bourbon/medium-wheat", "rye-recipe-bourbon/high-rye"], ["medium", "rye"]);
    await expectBoth(["wheated-bourbon/medium-wheat", "corn"], ["medium", "corn"]);
  });

  it("a blend of a wheated and a rye mashbill comes back once for either family and once for both", async () => {
    await expectBoth(["wheated-bourbon/traditional-wheat"], ["blend"]);
    await expectBoth(["rye-recipe-bourbon"], ["rye", "blend", "twoMedRye"]);
    await expectBoth(["wheated-bourbon", "rye-recipe-bourbon"], ["medium", "wheatFamilyOnly", "high", "blend", "hand", "rye", "twoMedRye"]);
  });

  it("unknown matches unknown, not calculated and stored values the catalog does not know, not a label with no mashbill", async () => {
    await expectBoth(["unknown"], ["unknown", "notCalculated", "bogusFamily", "bogusStyle", "cornWithStyle"]);
  });

  it("matches a hand pick by the pick, not by its grains", async () => {
    await expectBoth(["wheated-bourbon/high-wheat"], ["high", "hand"]);
  });

  it("holds together with the Mashbill filter and a Category that holds a match and a non-match", async () => {
    const mashbillOfHigh = (await db.select({ id: expressionMashbills.mashbillId }).from(expressionMashbills).where(eq(expressionMashbills.expressionId, L.high!)))[0]!.id;
    await expectBoth(["wheated-bourbon"], ["high"], { mashbillIds: [mashbillOfHigh] });
    await expectBoth(["corn"], [], { mashbillIds: [mashbillOfHigh] });
    // Category A holds medium, wheatFamilyOnly and blend (matches) and rye, unknown ones (non-matches); B holds high and hand.
    await expectBoth(["wheated-bourbon"], ["medium", "wheatFamilyOnly", "blend"], { categoryIds: [catA] });
    await expectBoth(["wheated-bourbon"], ["high", "hand"], { categoryIds: [catB] });
    await expectBoth(["corn"], [], { categoryIds: [catA] });
  });

  it("never matches the other account's labels", async () => {
    const result = await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles: ["wheated-bourbon", "corn"] }, owner);
    expect(result.rows.map((r) => r.id)).not.toContain(theirBottle);
    expect((await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles: ["wheated-bourbon", "corn"] }, owner)).rows.map((r) => r.id)).not.toContain(L.theirs);
    const theirs = await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles: ["wheated-bourbon"] }, stranger);
    expect(theirs.rows.map((r) => r.id)).toEqual([theirBottle]);
  });

  it("an empty selection filters nothing", async () => {
    await expectBoth([], Object.keys(B));
  });

  it("counts labels once per family and per style, with unknown last", async () => {
    const got = await facets(owner);
    const count = (token: string) => got.find((f) => f.token === token)?.count;
    expect(count("wheated-bourbon")).toBe(5);
    expect(count("wheated-bourbon/medium-wheat")).toBe(1);
    expect(count("wheated-bourbon/high-wheat")).toBe(2);
    expect(count("wheated-bourbon/traditional-wheat")).toBe(1);
    // The family-only mashbill counts under the family and under none.
    expect(count("wheated-bourbon/none")).toBe(1);
    // A label with two Medium rye mashbills is counted once; the blend adds one more.
    expect(count("rye-recipe-bourbon")).toBe(3);
    expect(count("rye-recipe-bourbon/medium-rye")).toBe(2);
    expect(count("rye-recipe-bourbon/high-rye")).toBe(1);
    // No rye mashbill lacks a style, so there is no none row; corn has no styles, so it never has one.
    expect(count("rye-recipe-bourbon/none")).toBeUndefined();
    expect(count("corn")).toBe(1);
    expect(count("corn/none")).toBeUndefined();
    // Unknown, not calculated, an unknown family, an unknown style and a style on a family without styles all agree with the filter.
    expect(count("unknown")).toBe(5);
    expect(got.at(-1)!.token).toBe("unknown");
    expect(got.map((f) => f.token)).toEqual(STYLE_TOKEN_ORDER.filter((t) => got.some((f) => f.token === t)));
    const tokens = got.map((f) => f.token);
    expect(tokens.indexOf("wheated-bourbon/high-wheat")).toBeLessThan(tokens.indexOf("wheated-bourbon/none"));
    expect(tokens.indexOf("wheated-bourbon/none")).toBeLessThan(tokens.indexOf("rye-recipe-bourbon"));
    expect(count("pot-still")).toBeUndefined();
    // Each row's count is what the filter returns.
    for (const { token, count: n } of got) {
      expect((await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles: [token] }, owner)).total, token).toBe(n);
    }
  });

  it("a label whose only matching mashbill link is marked inferred matches on both pages and is counted", async () => {
    const m = await mkMashbill(owner, "four-grain-bourbon", null);
    const made = await mkLabel(owner, ownerBrand, catA, "inferredOnly", [m]);
    try {
      await db.update(expressionMashbills).set({ isInferred: true }).where(eq(expressionMashbills.mashbillId, m));
      const bottlePage = await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles: ["four-grain-bourbon"] }, owner);
      expect(bottlePage.rows.map((r) => r.id)).toEqual([made.bottle]);
      expect(bottlePage.total).toBe(1);
      const labelPage = await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles: ["four-grain-bourbon"] }, owner);
      expect(labelPage.rows.map((r) => r.id)).toEqual([made.label]);
      expect(labelPage.total).toBe(1);
      expect((await facets(owner)).find((f) => f.token === "four-grain-bourbon")?.count).toBe(1);
    } finally {
      await drop([made.label]);
    }
  });

  it("a label with no bottles and labels with two each: exact ids and totals on both pages, and the counts are of labels", async () => {
    const style = "rye-whiskey/high-rye-whiskey";
    const made: Array<{ label: number; bottle: number }> = [];
    try {
      for (const key of ["noBottles", "twoBottlesA", "twoBottlesB"]) {
        made.push(await mkLabel(owner, ownerBrand, catA, key, [await mkMashbill(owner, "rye-whiskey", "high-rye-whiskey")]));
      }
      const [none, twoA, twoB] = made as [(typeof made)[number], (typeof made)[number], (typeof made)[number]];
      await db.delete(bottles).where(eq(bottles.id, none.bottle));
      const extra = await db.insert(bottles).values([twoA, twoB].map((l) => ({ ownerId: owner, expressionId: l.label }))).returning({ id: bottles.id });
      const bottleIds = [twoA.bottle, twoB.bottle, ...extra.map((b) => b.id)].sort((x, y) => x - y);

      const bottlePage = await queryBottles({ ...DEFAULT_FILTERS, pageSize: 100, styles: [style] }, owner);
      expect(bottlePage.rows.map((r) => r.id).sort((x, y) => x - y)).toEqual(bottleIds);
      expect(bottlePage.total).toBe(4);
      const labelPage = await queryLabelList({ ...DEFAULT_LIST_STATE, pageSize: 250, group: "none", styles: [style] }, owner);
      expect(labelPage.rows.map((r) => r.id).sort((x, y) => x - y)).toEqual(made.map((m) => m.label).sort((x, y) => x - y));
      expect(labelPage.total).toBe(3);
      // Three labels, four bottles: the count is of labels.
      const got = await facets(owner);
      expect(got.find((f) => f.token === style)?.count).toBe(3);
      expect(got.find((f) => f.token === "rye-whiskey")?.count).toBe(3);
    } finally {
      await drop(made.map((m) => m.label));
    }
  });

  it("counts the other account's labels only for them", async () => {
    const theirs = await facets(stranger);
    expect(theirs.map((f) => [f.token, f.count])).toEqual([["wheated-bourbon", 1], ["wheated-bourbon/medium-wheat", 1], ["corn", 1]]);
    expect(theirs.map((f) => f.token)).not.toContain("wheated-bourbon/none");
  });

  it("narrows GET /api/v1/bottles with no route change", async () => {
    const { GET } = await import("@/app/api/v1/bottles/route");
    const get = async (query: string) => {
      const res = await GET(new NextRequest(`https://rickhouse.example.com/api/v1/bottles?size=100&${query}`));
      const body = (await res.json()) as { total: number; bottles: Array<{ id: number }> };
      return { total: body.total, ids: body.bottles.map((b) => b.id).sort((x, y) => x - y) };
    };
    const family = ["medium", "wheatFamilyOnly", "high", "blend", "hand"].map((k) => B[k]!).sort((x, y) => x - y);
    expect(await get("style=wheated-bourbon")).toEqual({ total: 5, ids: family });
    expect(await get("style=wheated-bourbon/medium-wheat")).toEqual({ total: 1, ids: [B.medium] });
    expect((await get("style=nope")).total).toBe(Object.keys(B).length);
  });
});
