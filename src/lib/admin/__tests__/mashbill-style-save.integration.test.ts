import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { styleColumns } from "@/lib/mashbill-styles/rule";
import { brands, categories, expressions, mashbillGrains, mashbills, users } from "@/db/schema";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("saving a mashbill stores its family and style", () => {
  let db: typeof import("@/db").db;
  let save: typeof import("../registry").RESOURCES.mashbills.save;
  let list: typeof import("../registry").RESOURCES.mashbills.list;
  let writeLabel: typeof import("@/lib/expressions/save").writeLabel;
  let owner: number;
  let other: number;
  let madeCategory: number | null = null;
  let serial = 0;

  const rye = (...pairs: Array<[string, number]>) => JSON.stringify(pairs.map(([grain, percent]) => ({ grain, percent: String(percent) })));
  const r78 = rye(["Corn", 78], ["Rye", 10], ["Malted Barley", 12]);
  const r72 = rye(["Corn", 72], ["Rye", 18], ["Malted Barley", 10]);
  // One account cannot hold the same recipe twice, so each test below uses its own.
  const r70 = rye(["Corn", 70], ["Rye", 20], ["Malted Barley", 10]);
  const r80 = rye(["Corn", 80], ["Rye", 8], ["Malted Barley", 12]);
  const r74 = rye(["Corn", 74], ["Rye", 14], ["Malted Barley", 12]);
  const r68 = rye(["Corn", 68], ["Rye", 20], ["Malted Barley", 12]);
  const r66 = rye(["Corn", 66], ["Rye", 22], ["Malted Barley", 12]);
  const r64 = rye(["Corn", 64], ["Rye", 24], ["Malted Barley", 12]);
  const r62 = rye(["Corn", 62], ["Rye", 26], ["Malted Barley", 12]);
  const r76 = rye(["Corn", 76], ["Rye", 12], ["Malted Barley", 12]);
  const name = () => `ms-save-${Date.now()}-${++serial}`;
  const fields = async (id: number) => {
    const [row] = await db.select().from(mashbills).where(eq(mashbills.id, id));
    return { styleFamily: row!.styleFamily, styleLevel: row!.styleLevel, stylePicked: row!.stylePicked };
  };
  const grainsOf = async (id: number) =>
    (await db.select({ grain: mashbillGrains.grain, percent: mashbillGrains.percent }).from(mashbillGrains).where(eq(mashbillGrains.mashbillId, id)).orderBy(mashbillGrains.position))
      .map((g) => `${g.grain} ${Number(g.percent)}`);
  const saved = async (raw: Record<string, string>, id: number | null = null, as = owner) => {
    const result = await save({ name: "", notes: "", ...raw }, id, as);
    if (!result.ok) throw new Error(`save failed: ${JSON.stringify(result)}`);
    return result.id;
  };
  const makeUser = async () => {
    const n = name();
    const [row] = await db.insert(users).values({ name: n, email: `${n}@example.test`, username: n }).returning({ id: users.id });
    return row!.id;
  };

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_mashstyles_test") {
      throw new Error("Mashbill style save tests require rickhouse_mashstyles_test");
    }
    process.env.SESSION_SECRET ??= "x".repeat(40);
    ({ db } = await import("@/db"));
    const [{ name: connected }] = (await db.execute(sql`select current_database() as name`)) as unknown as [{ name: string }];
    if (connected !== "rickhouse_mashstyles_test") throw new Error(`Connected to ${connected}, not rickhouse_mashstyles_test`);
    const { RESOURCES } = await import("../registry");
    save = RESOURCES.mashbills.save;
    list = RESOURCES.mashbills.list;
    ({ writeLabel } = await import("@/lib/expressions/save"));
    owner = await makeUser();
    other = await makeUser();
  });

  afterAll(async () => {
    if (!db) return;
    // Deleting a user removes its brands, labels and mashbills.
    for (const id of [owner, other]) if (id) await db.delete(users).where(eq(users.id, id));
    if (madeCategory) await db.delete(categories).where(eq(categories.id, madeCategory));
  });

  it("stores the rule's answer for a recipe, and recalculates it when the recipe is edited", async () => {
    // The other account holds the same recipe, picked by hand to something else. It must not move.
    const theirs = await saved({ grains: r78, styleChoice: "wheated-bourbon/high-wheat" }, null, other);
    const id = await saved({ grains: r78 });
    expect(await fields(id)).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "traditional-rye", stylePicked: false });
    await saved({ grains: r72 }, id);
    expect(await fields(id)).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false });
    expect(await grainsOf(id)).toEqual(["Corn 72", "Rye 18", "Malted Barley 10"]);
    expect(await fields(theirs)).toEqual({ styleFamily: "wheated-bourbon", styleLevel: "high-wheat", stylePicked: true });
  });

  it("keeps a hand pick through a recipe edit, and returns to the rule when saved as Automatic", async () => {
    const theirs = await saved({ grains: r70, styleChoice: "rye-whiskey/standard-rye" }, null, other);
    const id = await saved({ grains: r76, styleChoice: "wheated-bourbon" });
    expect(await fields(id)).toEqual({ styleFamily: "wheated-bourbon", styleLevel: null, stylePicked: true });
    await saved({ grains: r70, styleChoice: "wheated-bourbon" }, id);
    expect(await fields(id)).toEqual({ styleFamily: "wheated-bourbon", styleLevel: null, stylePicked: true });
    await saved({ grains: r70, styleChoice: "" }, id);
    expect(await fields(id)).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false });
    expect(await fields(theirs)).toEqual({ styleFamily: "rye-whiskey", styleLevel: "standard-rye", stylePicked: true });
  });

  it("does not read the style from the name", async () => {
    const id = await saved({ isSecret: "on", name: `${name()} (High Rye)`, grains: r78 });
    expect(await fields(id)).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "traditional-rye", stylePicked: false });
  });

  it("saves a Generic with no choice as Unknown, even when the form still carried grains", async () => {
    const id = await saved({ isGeneric: "on", name: name(), grains: r78 });
    expect(await fields(id)).toEqual({ styleFamily: "unknown", styleLevel: null, stylePicked: false });
    expect(await grainsOf(id)).toEqual([]);
    // A recipe saved first, then turned into a Generic, loses its grains.
    const turned = await saved({ grains: r76 });
    await saved({ isGeneric: "on", name: name(), grains: r76 }, turned);
    expect(await grainsOf(turned)).toEqual([]);
    const picked = await saved({ isGeneric: "on", name: name(), grains: "[]", styleChoice: "rye-whiskey/high-rye-whiskey" });
    expect(await fields(picked)).toEqual({ styleFamily: "rye-whiskey", styleLevel: "high-rye-whiskey", stylePicked: true });
  });

  it("keeps a pick when an edit does not mention the style, and Automatic only when it says so", async () => {
    const id = await saved({ grains: r66, styleChoice: "wheated-bourbon" });
    await saved({ grains: r68 }, id);
    expect(await fields(id)).toEqual({ styleFamily: "wheated-bourbon", styleLevel: null, stylePicked: true });
    expect(await grainsOf(id)).toEqual(["Corn 68", "Rye 20", "Malted Barley 12"]);
    await saved({ grains: r68, styleChoice: "" }, id);
    expect(await fields(id)).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false });
    // Omitting it on an unpicked row leaves the rule in charge.
    await saved({ grains: r64 }, id);
    expect(await fields(id)).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false });
  });

  it.each([
    ["rounding 72.982 and 8.004", [["Corn", 72.982], ["Rye", 8.004], ["Malted Rye", 8.004], ["Malted Barley", 11.01]], "traditional-rye"],
    ["a half that binary floats round down (1.255)", [["Corn", 62], ["Rye", 26.744], ["Malted Rye", 1.255], ["Malted Barley", 10]], "high-rye"],
  ] as Array<[string, Array<[string, number]>, string]>)("classifies the shares as they are stored: %s", async (_label, shares, level) => {
    const id = await saved({ grains: rye(...shares) });
    const [row] = await db.select().from(mashbills).where(eq(mashbills.id, id));
    const stored = await db.select({ grain: mashbillGrains.grain, percent: mashbillGrains.percent }).from(mashbillGrains).where(eq(mashbillGrains.mashbillId, id)).orderBy(mashbillGrains.position);
    expect({ styleFamily: row!.styleFamily, styleLevel: row!.styleLevel, stylePicked: row!.stylePicked })
      .toEqual(styleColumns({ grains: stored, isPartial: false, isGeneric: false, picked: null }));
    expect(row!.styleLevel).toBe(level);
  });

  it("refuses to save over another account's mashbill, and leaves it alone", async () => {
    const theirs = await saved({ grains: r66, styleChoice: "wheated-bourbon/high-wheat" }, null, other);
    const before = { fields: await fields(theirs), grains: await grainsOf(theirs) };
    const result = await save({ name: "", notes: "", grains: r62, styleChoice: "" }, theirs, owner);
    expect(result.ok).toBe(false);
    const omitted = await save({ name: "", notes: "", grains: r62 }, theirs, owner);
    expect(omitted.ok).toBe(false);
    expect({ fields: await fields(theirs), grains: await grainsOf(theirs) }).toEqual(before);
  });

  it("lists the label and the choice", async () => {
    const id = await saved({ grains: r80 });
    const picked = await saved({ grains: r74, styleChoice: "rye-whiskey/standard-rye" });
    const rows = await list(owner);
    const row = (want: number) => rows.find((r) => r.id === want)!;
    expect(row(id).cells.style).toBe("Rye-recipe Bourbon · Traditional rye");
    expect(row(id).values.styleChoice).toBe("");
    expect(row(picked).cells.style).toBe("Rye Whiskey · Standard rye");
    expect(row(picked).values.styleChoice).toBe("rye-whiskey/standard-rye");
  });

  it("stores malt-100 on the mashbill a single malt label creates", async () => {
    let [category] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, "american-single-malt"));
    if (!category) {
      [category] = await db.insert(categories).values({ name: `ms-single-malt-${Date.now()}`, slug: "american-single-malt", fieldGroup: "whiskey" }).returning({ id: categories.id });
      madeCategory = category!.id;
    }
    const n = name();
    const [brand] = await db.insert(brands).values({ ownerId: owner, name: n, slug: n }).returning({ id: brands.id });
    const noLinks = { distilleries: [], mashbills: [], finishes: [] };
    const label = await db.transaction((tx) =>
      writeLabel(tx, owner, null, { brandId: brand!.id, categoryId: category!.id, name: n, slug: n }, noLinks));
    const [link] = await db.execute(sql`select mashbill_id from expression_mashbills where expression_id = ${label}`) as unknown as [{ mashbill_id: number }];
    expect(await fields(link!.mashbill_id)).toEqual({ styleFamily: "malt-100", styleLevel: null, stylePicked: false });
    const grains = await db.select().from(mashbillGrains).where(eq(mashbillGrains.mashbillId, link!.mashbill_id));
    expect(grains.map((g) => g.grain)).toEqual(["Malted Barley"]);
    await db.delete(expressions).where(eq(expressions.id, label));
  });
});
