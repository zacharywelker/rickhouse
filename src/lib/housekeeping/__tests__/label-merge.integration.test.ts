import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  bottles,
  brands,
  categories,
  expressionColas,
  expressionDistilleries,
  expressionIngredients,
  expressionNames,
  expressions,
  distilleries,
  housekeepingDismissals,
  housekeepingMerges,
  ingredients,
  tastingNotes,
  users,
} from "@/db/schema";

vi.mock("server-only", () => ({}));

// The rollback test makes the last step of a merge fail once; every other call goes through.
const control = { failClear: false };
vi.mock("@/lib/housekeeping/dismissals", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/housekeeping/dismissals")>();
  return {
    ...real,
    clearDismissalsFor: (...args: Parameters<typeof real.clearDismissalsFor>) => {
      if (control.failClear) {
        control.failClear = false;
        return Promise.reject(new Error("boom"));
      }
      return real.clearDismissalsFor(...args);
    },
  };
});

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("duplicate labels against a real database", () => {
  let db: typeof import("@/db").db;
  let q: typeof import("@/lib/housekeeping/duplicate-queries");
  let m: typeof import("@/lib/housekeeping/merge-reference");
  let d: typeof import("@/lib/housekeeping/dismissals");
  let owner: number;
  let other: number;
  let categoryId: number;
  let n = 0;
  const mine = { brands: [] as number[], labels: [] as number[], bottles: [] as number[], distilleries: [] as number[], ingredients: [] as number[] };
  const name = (base: string) => `${base} ${++n}`;
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const brand = async (ownerId = owner) => {
    const value = name("Lbl Brand");
    const [row] = await db.insert(brands).values({ ownerId, name: value, slug: slug(`${value}-${ownerId}`) }).returning();
    mine.brands.push(row!.id);
    return row!;
  };
  const label = async (brandId: number, value: string, extra: Partial<typeof expressions.$inferInsert> = {}, ownerId = owner) => {
    const [row] = await db
      .insert(expressions)
      .values({ ownerId, brandId, categoryId, name: value, slug: slug(`${value}-${brandId}-${++n}`), ...extra })
      .returning();
    mine.labels.push(row!.id);
    return row!;
  };
  const bottle = async (expressionId: number) => {
    const [row] = await db.insert(bottles).values({ ownerId: owner, expressionId }).returning();
    mine.bottles.push(row!.id);
    return row!;
  };
  const exists = async (id: number) => (await db.select().from(expressions).where(eq(expressions.id, id))).length === 1;
  const pairsOf = async (ownerId = owner) => (await q.listDuplicatePairs(ownerId, "labels", 200)).map((pair) => [pair.a.name, pair.b.name].sort().join(" | "));

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_housekeeping_test") {
      throw new Error("Housekeeping integration tests require rickhouse_housekeeping_test");
    }
    process.env.SESSION_SECRET ??= "x".repeat(40);
    q = await import("@/lib/housekeeping/duplicate-queries");
    m = await import("@/lib/housekeeping/merge-reference");
    d = await import("@/lib/housekeeping/dismissals");
    ({ db } = await import("@/db"));
    const accounts = await db.select().from(users).where(inArray(users.username, ["admin", "member"]));
    owner = accounts.find((row) => row.username === "admin")!.id;
    other = accounts.find((row) => row.username === "member")!.id;
    const [category] = await db.select().from(categories).where(eq(categories.slug, "bourbon"));
    categoryId = category!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(housekeepingMerges).where(inArray(housekeepingMerges.ownerId, [owner, other]));
    await db.delete(housekeepingDismissals).where(inArray(housekeepingDismissals.ownerId, [owner, other]));
    if (mine.bottles.length) await db.delete(tastingNotes).where(inArray(tastingNotes.bottleId, mine.bottles));
    if (mine.bottles.length) await db.delete(bottles).where(inArray(bottles.id, mine.bottles));
    if (mine.labels.length) await db.delete(expressions).where(inArray(expressions.id, mine.labels));
    if (mine.distilleries.length) await db.delete(distilleries).where(inArray(distilleries.id, mine.distilleries));
    if (mine.ingredients.length) await db.delete(ingredients).where(inArray(ingredients.id, mine.ingredients));
    if (mine.brands.length) await db.delete(brands).where(inArray(brands.id, mine.brands));
  });

  it("offers the same facts the server merge can carry", async () => {
    const { KEEPABLE } = await import("@/lib/housekeeping/label-facts");
    const { KEEPABLE_FACTS } = await import("@/lib/expressions/merge");
    expect([...KEEPABLE]).toEqual([...KEEPABLE_FACTS]);
  });

  describe("which labels are listed", () => {
    it("pairs near-identical labels of one brand, never across brands, and only the owner's", async () => {
      const home = await brand();
      const away = await brand();
      const a = await label(home.id, "Zed Reserve Bourbon");
      const b = await label(home.id, "Zed Reserve");
      await label(away.id, "Zed Reserve");
      const foreign = await brand(other);
      await label(foreign.id, "Zed Reserve", {}, other);
      await label(foreign.id, "Zed Reserve Bourbon", {}, other);

      const mineNow = await pairsOf();
      expect(mineNow).toContain("Zed Reserve | Zed Reserve Bourbon");
      expect(mineNow.filter((pair) => pair.includes("Zed Reserve")).length).toBe(1);
      const pair = (await q.listDuplicatePairs(owner, "labels", 200)).find((p) => [p.a.id, p.b.id].includes(a.id))!;
      expect(new Set([pair.a.id, pair.b.id])).toEqual(new Set([a.id, b.id]));
      expect(pair.reason).toMatch(/Bourbon/);
      // The count on the tab is the length of the list.
      expect((await q.countDuplicatePairs(owner)).labels).toBe(mineNow.length);
      // The other account sees only its own pair.
      expect((await pairsOf(other)).filter((p) => p.includes("Zed Reserve"))).toHaveLength(1);
    });

    it("does not pair labels whose numbers differ, and a dismissed pair is not listed again", async () => {
      const home = await brand();
      await label(home.id, "Quill 10");
      await label(home.id, "Quill 12");
      expect((await pairsOf()).some((pair) => pair.includes("Quill"))).toBe(false);

      const x = await label(home.id, "Mire Barrel");
      const y = await label(home.id, "Mire  Barrel!");
      const [first, second] = x.id < y.id ? [x.id, y.id] : [y.id, x.id];
      expect((await pairsOf()).some((pair) => pair.includes("Mire"))).toBe(true);
      await d.dismiss(owner, d.duplicateScope("labels"), d.pairKey(first, second));
      expect((await pairsOf()).some((pair) => pair.includes("Mire"))).toBe(false);
    });
  });

  describe("merging", () => {
    it("moves bottles, names and approvals, keeps chosen filled facts only, logs once and forgets the pair", async () => {
      const home = await brand();
      const survivor = await label(home.id, "Harbor Cask", { proof: "100", sizeMl: 750, upc: "999" });
      const removed = await label(home.id, "Harbor Casks", { proof: "101", msrp: "55.00", upc: null });
      await bottle(removed.id);
      await bottle(removed.id);
      await db.insert(expressionNames).values({ expressionId: removed.id, name: "Harbor Old", position: 0 });
      const first = Math.min(survivor.id, removed.id);
      const second = Math.max(survivor.id, removed.id);
      await d.dismiss(owner, d.duplicateScope("labels"), d.pairKey(first, second));
      await d.dismiss(owner, "ttb", String(removed.id));

      const preview = await m.previewMerge(owner, "labels", survivor.id, removed.id);
      expect(preview.blocked).toBeNull();
      expect(preview.moves).toEqual(expect.arrayContaining([{ label: "bottles", count: 2 }, { label: "older names", count: 2 }]));

      // "upc" is chosen but the removed label has none, so it must not blank anything; "proof" and "msrp" carry over.
      const summary = await m.mergeReference(owner, "labels", survivor.id, removed.id, ["proof", "msrp", "upc", "ownerId", "notAFact"]);
      expect(summary).toMatchObject({ survivorName: "Harbor Cask", removedName: "Harbor Casks", adopted: ["proof", "msrp"] });
      expect(await exists(removed.id)).toBe(false);
      const [kept] = await db.select().from(expressions).where(eq(expressions.id, survivor.id));
      expect(Number(kept!.proof)).toBe(101);
      expect(Number(kept!.msrp)).toBe(55);
      expect(kept!.sizeMl).toBe(750);
      // The removed label had no UPC and it was chosen: the survivor's own must survive.
      expect(kept!.upc).toBe("999");
      expect(await db.select().from(bottles).where(eq(bottles.expressionId, survivor.id))).toHaveLength(2);
      const names = (await db.select().from(expressionNames).where(eq(expressionNames.expressionId, survivor.id))).map((row) => row.name).sort();
      expect(names).toEqual(["Harbor Old", "Harbor Casks"].sort());

      const log = (await db.select().from(housekeepingMerges).where(eq(housekeepingMerges.survivorId, survivor.id)));
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ kind: "labels", removedId: removed.id, adopted: ["proof", "msrp"] });
      expect(log[0]!.moved).toEqual(expect.arrayContaining([{ label: "bottles", count: 2 }]));
      const left = await db.select().from(housekeepingDismissals).where(eq(housekeepingDismissals.ownerId, owner));
      expect(left.some((row) => row.key === d.pairKey(first, second) || (row.scope === "ttb" && row.key === String(removed.id)))).toBe(false);
    });

    it("offers a gap ticked and a conflict unticked, reading the category by name, in both directions", async () => {
      const home = await brand();
      const rich = await label(home.id, "Offer Rich", { proof: "100", msrp: "40" });
      const thin = await label(home.id, "Offer Thin", { proof: "101", msrp: null, upc: "0123" });
      const rows = (await m.previewMerge(owner, "labels", rich.id, thin.id)).adoptable;
      // The removed (thin) label has a different proof, and a UPC the survivor lacks; it has no MSRP to offer.
      expect(rows.map((row) => row.field)).toEqual(["proof", "upc"]);
      expect(rows[0]).toMatchObject({ display: "101", current: "100", defaultOn: false });
      expect(rows[1]).toMatchObject({ display: "0123", current: null, defaultOn: true });
      const back = (await m.previewMerge(owner, "labels", thin.id, rich.id)).adoptable;
      expect(back.map((row) => row.field)).toEqual(["proof", "msrp"]);
      expect(back[1]).toMatchObject({ display: "$40.00", defaultOn: true });
    });

    it("says what a label merge leaves behind", async () => {
      const home = await brand();
      const survivor = await label(home.id, "Leftover Keep");
      const removed = await label(home.id, "Leftover Gone");
      const [dist] = await db.insert(distilleries).values({ ownerId: owner, name: name("Lbl Dist"), slug: slug(name("lbl-dist")) }).returning();
      mine.distilleries.push(dist!.id);
      await db.insert(expressionDistilleries).values({ expressionId: removed.id, distilleryId: dist!.id });
      const preview = await m.previewMerge(owner, "labels", survivor.id, removed.id);
      expect(preview.dropped).toEqual([{ label: "distilleries", count: 1 }]);
    });

    it("warns about the ingredients it would delete, and counts only what really moves", async () => {
      const home = await brand();
      const survivor = await label(home.id, "Count Keep");
      // The survivor already has the removed label's own name and one of its older names as older names.
      const removed = await label(home.id, "Count Gone");
      await db.insert(expressionNames).values([
        { expressionId: survivor.id, name: "Count Gone", position: 0 },
        { expressionId: survivor.id, name: "Shared Old", position: 1 },
        { expressionId: removed.id, name: "Shared Old", position: 0 },
        { expressionId: removed.id, name: "Only Old", position: 1 },
      ]);
      const [ingredient] = await db.insert(ingredients).values({ ownerId: owner, kind: "distillate", name: name("Lbl Ing") }).returning();
      mine.ingredients.push(ingredient!.id);
      await db.insert(expressionIngredients).values({ expressionId: removed.id, ingredientId: ingredient!.id, position: 0 });

      const preview = await m.previewMerge(owner, "labels", survivor.id, removed.id);
      expect(preview.dropped).toEqual([{ label: "ingredients", count: 1 }]);
      // "Count Gone" and "Shared Old" are already the survivor's, so only "Only Old" moves.
      expect(preview.moves).toEqual([{ label: "older names", count: 1 }]);
      const summary = await m.mergeReference(owner, "labels", survivor.id, removed.id, []);
      expect(summary.moves).toEqual(preview.moves);
    });

    it("an age given only in months is kept when asked for, and never blanks a survivor's age when the other has none", async () => {
      const home = await brand();
      const survivor = await label(home.id, "Months Keep", { ageYears: "3.0" });
      const monthsOnly = await label(home.id, "Months Gone", { ageMonths: 18 });
      const none = await label(home.id, "Months None");
      const offered = (await m.previewMerge(owner, "labels", survivor.id, monthsOnly.id)).adoptable;
      expect(offered.find((offer) => offer.field === "ageYears")).toMatchObject({ display: "18 months", current: "3 years", defaultOn: false });
      await m.mergeReference(owner, "labels", survivor.id, none.id, ["ageYears"]);
      expect(Number((await db.select().from(expressions).where(eq(expressions.id, survivor.id)))[0]!.ageYears)).toBe(3);
      await m.mergeReference(owner, "labels", survivor.id, monthsOnly.id, ["ageYears"]);
      expect(await db.select().from(expressions).where(eq(expressions.id, survivor.id))).toMatchObject([{ ageYears: null, ageMonths: 18 }]);
    });

    it("keeping the age takes its months, days and source with it", async () => {
      const home = await brand();
      const survivor = await label(home.id, "Age Keep", { ageYears: "8.0", ageMonths: 96, ageYearsSource: "derived" });
      const removed = await label(home.id, "Age Gone", { ageYears: "10.0", ageMonths: 120, ageDays: 3, ageYearsSource: "entered" });
      await m.mergeReference(owner, "labels", survivor.id, removed.id, ["ageYears"]);
      const [row] = await db.select().from(expressions).where(eq(expressions.id, survivor.id));
      expect(Number(row!.ageYears)).toBe(10);
      expect(row).toMatchObject({ ageMonths: 120, ageDays: 3, ageYearsSource: "entered" });
    });

    it("a failure after the rows moved rolls the whole merge back, log included", async () => {
      const home = await brand();
      const survivor = await label(home.id, "Rollback Keep", { proof: "90" });
      const removed = await label(home.id, "Rollback Gone", { proof: "95" });
      await bottle(removed.id);
      control.failClear = true;
      await expect(m.mergeReference(owner, "labels", survivor.id, removed.id, ["proof"])).rejects.toThrow("boom");
      expect(await exists(removed.id)).toBe(true);
      expect(await db.select().from(bottles).where(eq(bottles.expressionId, removed.id))).toHaveLength(1);
      expect(Number((await db.select().from(expressions).where(eq(expressions.id, survivor.id)))[0]!.proof)).toBe(90);
      expect(await db.select().from(housekeepingMerges).where(eq(housekeepingMerges.survivorId, survivor.id))).toHaveLength(0);
    });

    it("refuses another account's label, a label merged into itself, and one that is already gone", async () => {
      const home = await brand();
      const foreign = await brand(other);
      const mineLabel = await label(home.id, "Scope Mine");
      const theirs = await label(foreign.id, "Scope Theirs", {}, other);
      await expect(m.mergeReference(owner, "labels", mineLabel.id, theirs.id, [])).rejects.toMatchObject({ code: "gone" });
      await expect(m.mergeReference(owner, "labels", theirs.id, mineLabel.id, [])).rejects.toMatchObject({ code: "gone" });
      await expect(m.mergeReference(owner, "labels", mineLabel.id, mineLabel.id, [])).rejects.toMatchObject({ code: "same" });
      expect(await exists(theirs.id)).toBe(true);
      expect(await exists(mineLabel.id)).toBe(true);
      expect((await m.previewMerge(owner, "labels", mineLabel.id, theirs.id)).blocked).toMatch(/already been merged/);
    });
  });
});
