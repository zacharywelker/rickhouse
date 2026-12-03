import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  brands,
  categories,
  distilleries,
  expressionDistilleries,
  expressionMashbills,
  expressions,
  housekeepingDismissals,
  mashbillGrains,
  mashbills,
  users,
} from "@/db/schema";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("mashbill and distillery suggestions against a real database", () => {
  let db: typeof import("@/db").db;
  let q: typeof import("@/lib/housekeeping/missing-queries");
  let r: typeof import("@/lib/housekeeping/missing-record-queries");
  let dismissals: typeof import("@/lib/housekeeping/dismissals");
  let owner: number;
  let other: number;
  const cat: Record<string, number> = {};
  let n = 0;
  const mine = { brands: [] as number[], labels: [] as number[], distilleries: [] as number[], mashbills: [] as number[] };
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const brand = async (extra: Partial<typeof brands.$inferInsert> = {}, ownerId = owner) => {
    const name = `Ms7 Brand ${++n}`;
    const [row] = await db.insert(brands).values({ ownerId, name, slug: slug(`${name}-${ownerId}`), ...extra }).returning();
    mine.brands.push(row!.id);
    return row!;
  };
  const label = async (brandId: number, category: string, ownerId = owner) => {
    const name = `Ms7 Label ${++n}`;
    const [row] = await db
      .insert(expressions)
      .values({ ownerId, brandId, categoryId: cat[category]!, name, slug: slug(`${name}-${brandId}`), msrp: "40", proof: "90", ageYears: "4" })
      .returning();
    mine.labels.push(row!.id);
    return row!;
  };
  const distillery = async (extra: Partial<typeof distilleries.$inferInsert> = {}, ownerId = owner) => {
    const name = `Ms7 Dist ${++n}`;
    const [row] = await db.insert(distilleries).values({ ownerId, name, slug: slug(`${name}-${ownerId}`), city: "Frankfort", ...extra }).returning();
    mine.distilleries.push(row!.id);
    return row!;
  };
  const link = (expressionId: number, ...distilleryIds: number[]) =>
    db.insert(expressionDistilleries).values(distilleryIds.map((distilleryId, position) => ({ expressionId, distilleryId, position })));
  const recipe = async (corn: number, rye: number, malt: number, ownerId = owner) => {
    const [row] = await db.insert(mashbills).values({ ownerId }).returning();
    mine.mashbills.push(row!.id);
    await db.insert(mashbillGrains).values([
      { mashbillId: row!.id, grain: "Corn", percent: String(corn), position: 0 },
      { mashbillId: row!.id, grain: "Rye", percent: String(rye), position: 1 },
      { mashbillId: row!.id, grain: "Malted Barley", percent: String(malt), position: 2 },
    ]);
    return row!;
  };
  const linkMashbill = (expressionId: number, mashbillId: number) => db.insert(expressionMashbills).values({ expressionId, mashbillId, position: 0 });

  const gap = async (field: "mashbill" | "distillery", ownerId = owner) => new Set(await r.labelGapIds(ownerId, field));
  const suggestion = async (field: "mashbill" | "distillery", id: number) => (await r.labelSuggestions(owner, field, [id])).get(id);

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_housekeeping_test") {
      throw new Error("Housekeeping integration tests require rickhouse_housekeeping_test");
    }
    process.env.SESSION_SECRET ??= "x".repeat(40);
    q = await import("@/lib/housekeeping/missing-queries");
    r = await import("@/lib/housekeeping/missing-record-queries");
    dismissals = await import("@/lib/housekeeping/dismissals");
    ({ db } = await import("@/db"));
    const accounts = await db.select().from(users).where(inArray(users.username, ["admin", "member"]));
    owner = accounts.find((row) => row.username === "admin")!.id;
    other = accounts.find((row) => row.username === "member")!.id;
    for (const row of await db.select().from(categories)) cat[row.slug] = row.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(housekeepingDismissals).where(inArray(housekeepingDismissals.ownerId, [owner, other]));
    if (mine.labels.length) await db.delete(expressions).where(inArray(expressions.id, mine.labels));
    if (mine.distilleries.length) await db.delete(distilleries).where(inArray(distilleries.id, mine.distilleries));
    if (mine.mashbills.length) await db.delete(mashbills).where(inArray(mashbills.id, mine.mashbills));
    if (mine.brands.length) await db.delete(brands).where(inArray(brands.id, mine.brands));
  });

  describe("which labels are listed", () => {
    it("lists a label with no distillery, not one that has one or a placeholder, a non-distiller producer's, or another account's", async () => {
      const home = await brand();
      const bare = await label(home.id, "bourbon");
      const linked = await label(home.id, "bourbon");
      await link(linked.id, (await distillery()).id);
      const placeholder = await label(home.id, "bourbon");
      await link(placeholder.id, (await distillery({ disclosure: "undisclosed", name: `Undisclosed (Kentucky) ${++n}` })).id);
      const sourced = await brand({ isNdp: true });
      const sourcedLabel = await label(sourced.id, "bourbon");
      const theirs = await label((await brand({}, other)).id, "bourbon", other);
      const set = await gap("distillery");
      expect(set.has(bare.id)).toBe(true);
      for (const not of [linked, placeholder, sourcedLabel, theirs]) expect(set.has(not.id), not.name).toBe(false);
      expect((await gap("distillery", other)).has(theirs.id)).toBe(true);
      await dismissals.dismiss(owner, "missing:labels:distillery", String(bare.id));
      expect((await gap("distillery")).has(bare.id)).toBe(false);
    });

    it("lists a label with no mashbill only where the form has a mashbill picker, and not under an undisclosed distillery", async () => {
      const home = await brand();
      const bourbon = await label(home.id, "bourbon");
      const rum = await label(home.id, "rum");
      const vodka = await label(home.id, "vodka");
      const hasOne = await label(home.id, "bourbon");
      await linkMashbill(hasOne.id, (await recipe(75, 13, 12)).id);
      const hidden = await label(home.id, "bourbon");
      await link(hidden.id, (await distillery({ disclosure: "undisclosed", name: `Undisclosed (Indiana) ${++n}` })).id);
      // Absinthe, akvavit and shochu use ingredients: the mashbill picker draws nothing for them.
      const absinthe = await label(home.id, "absinthe");
      const shochu = await label(home.id, "shochu");
      const set = await gap("mashbill");
      for (const not of [absinthe, shochu]) expect(set.has(not.id), not.name).toBe(false);
      expect(set.has(bourbon.id)).toBe(true);
      for (const not of [rum, vodka, hasOne, hidden]) expect(set.has(not.id), not.name).toBe(false);
      // A label with an undisclosed distillery is also left out of the distillery pill, for the other reason: it has a link.
      expect((await gap("distillery")).has(hidden.id)).toBe(false);
    });
  });

  describe("distillery suggestions", () => {
    it("suggests the distillery three or more siblings share, naming how many", async () => {
      const home = await brand();
      const dist = await distillery();
      for (let i = 0; i < 4; i += 1) await link((await label(home.id, "bourbon")).id, dist.id);
      const target = await label(home.id, "bourbon");
      expect(await suggestion("distillery", target.id)).toEqual({ evidence: `4 of 4 other ${home.name} labels use ${dist.name}`, accept: true });
      expect(await r.suggestionToAccept(owner, "distillery", target.id)).toEqual({ distilleryIds: [dist.id] });
    });

    it("suggests nothing when siblings disagree, when fewer than three have one, or when only labels of another category have it", async () => {
      const home = await brand();
      const a = await distillery();
      const b = await distillery();
      for (const d of [a, a, b]) await link((await label(home.id, "bourbon")).id, d.id);
      const disagree = await label(home.id, "bourbon");
      expect(await suggestion("distillery", disagree.id)).toMatchObject({ accept: false, evidence: `The other ${home.name} labels use 2 different distilleries` });
      expect(await r.suggestionToAccept(owner, "distillery", disagree.id)).toBeNull();

      const small = await brand();
      for (let i = 0; i < 2; i += 1) await link((await label(small.id, "bourbon")).id, a.id);
      const few = await label(small.id, "bourbon");
      expect(await suggestion("distillery", few.id)).toEqual({ evidence: `Only 2 other ${small.name} labels have one`, accept: false });

      const mixed = await brand();
      for (let i = 0; i < 3; i += 1) await link((await label(mixed.id, "bourbon")).id, a.id);
      const rye = await label(mixed.id, "rye");
      // Three bourbons agree, but the rye's siblings are the ryes: none.
      expect(await suggestion("distillery", rye.id)).toEqual({ evidence: `No other ${mixed.name} labels have one`, accept: false });
    });

    it("ignores siblings with none and siblings with only a placeholder, and treats a blend as a set whatever its order", async () => {
      const home = await brand();
      const a = await distillery();
      const b = await distillery();
      await label(home.id, "bourbon"); // a sibling with none: ignored, not a disagreement
      await link((await label(home.id, "bourbon")).id, (await distillery({ disclosure: "undisclosed", name: `Undisclosed (Texas) ${++n}` })).id);
      await link((await label(home.id, "bourbon")).id, a.id, b.id);
      await link((await label(home.id, "bourbon")).id, b.id, a.id);
      await link((await label(home.id, "bourbon")).id, a.id, b.id);
      const target = await label(home.id, "bourbon");
      expect(await r.suggestionToAccept(owner, "distillery", target.id)).toEqual({ distilleryIds: [a.id, b.id].sort((x, y) => x - y) });
    });

    it("suggests a blend in the siblings' own order, not sorted by id", async () => {
      const home = await brand();
      const first = await distillery();
      const second = await distillery();
      // The second-made distillery is listed first on every sibling.
      for (let i = 0; i < 3; i += 1) await link((await label(home.id, "bourbon")).id, second.id, first.id);
      const target = await label(home.id, "bourbon");
      expect(await r.suggestionToAccept(owner, "distillery", target.id)).toEqual({ distilleryIds: [second.id, first.id] });
    });

    it("never reads another account's labels or distilleries", async () => {
      const home = await brand();
      const theirs = await brand({}, other);
      const theirDist = await distillery({}, other);
      for (let i = 0; i < 3; i += 1) await link((await label(theirs.id, "bourbon", other)).id, theirDist.id);
      const target = await label(home.id, "bourbon");
      expect(await suggestion("distillery", target.id)).toMatchObject({ accept: false });
      expect((await r.labelSuggestions(owner, "distillery", [(await label(theirs.id, "bourbon", other)).id])).size).toBe(0);
    });
  });

  describe("mashbill suggestions", () => {
    it("suggests the recipe three or more siblings share, even when each carries it in a different mashbill row", async () => {
      const home = await brand();
      const first = await recipe(75, 13, 12);
      const second = await recipe(75, 13, 12);
      const third = await recipe(75, 13, 12);
      await linkMashbill((await label(home.id, "bourbon")).id, first.id);
      await linkMashbill((await label(home.id, "bourbon")).id, first.id);
      await linkMashbill((await label(home.id, "bourbon")).id, second.id);
      await linkMashbill((await label(home.id, "bourbon")).id, third.id);
      const target = await label(home.id, "bourbon");
      const shown = await suggestion("mashbill", target.id);
      expect(shown).toMatchObject({ accept: true });
      expect(shown!.evidence).toContain("4 of 4 other");
      expect(shown!.evidence).toContain("75% Corn");
      // The row to link is the most common of those carrying the recipe.
      expect(await r.suggestionToAccept(owner, "mashbill", target.id)).toEqual({ mashbillIds: [first.id] });
    });

    it("suggests a generic mashbill (a style with no grains) by its name, and never fails the page for want of a recipe to show", async () => {
      const home = await brand();
      const [generic] = await db.insert(mashbills).values({ ownerId: owner, name: `High Rye ${++n}`, isGeneric: true }).returning();
      mine.mashbills.push(generic!.id);
      for (let i = 0; i < 3; i += 1) await linkMashbill((await label(home.id, "bourbon")).id, generic!.id);
      const target = await label(home.id, "bourbon");
      const shown = await suggestion("mashbill", target.id);
      expect(shown).toMatchObject({ accept: true });
      expect(shown!.evidence).toBe(`3 of 3 other ${home.name} labels use ${generic!.name}`);
      expect(await r.suggestionToAccept(owner, "mashbill", target.id)).toEqual({ mashbillIds: [generic!.id] });
      // The row list the page renders carries it too.
      expect((await q.listMissing(owner, "labels", "mashbill", 0, 5000)).find((row) => row.id === target.id)?.suggestion?.accept).toBe(true);
    });

    it("is exact: a different percentage is a different recipe, so no suggestion", async () => {
      const home = await brand();
      const standard = await recipe(75, 13, 12);
      const close = await recipe(74, 14, 12);
      for (const m of [standard, standard, close]) await linkMashbill((await label(home.id, "bourbon")).id, m.id);
      const target = await label(home.id, "bourbon");
      expect(await suggestion("mashbill", target.id)).toMatchObject({ accept: false, evidence: `The other ${home.name} labels use 2 different mashbills` });
    });
  });

  describe("the queues and the pills", () => {
    it("counts and lists agree, a row carries its suggestion, and one record is checked by the same rule", async () => {
      const home = await brand();
      const dist = await distillery();
      for (let i = 0; i < 3; i += 1) await link((await label(home.id, "bourbon")).id, dist.id);
      const target = await label(home.id, "bourbon");
      const rows = await q.listMissing(owner, "labels", "distillery", 0, 5000);
      const row = rows.find((item) => item.id === target.id);
      expect(row?.suggestion).toEqual({ evidence: `3 of 3 other ${home.name} labels use ${dist.name}`, accept: true });
      expect((await q.countMissing(owner))["labels:distillery"]).toBe(rows.length);
      expect(await q.stillLacking(owner, "labels", "distillery", target.id)).toEqual({ country: null });
      await link(target.id, dist.id);
      expect(await q.stillLacking(owner, "labels", "distillery", target.id)).toBeNull();
      expect((await db.select().from(expressionDistilleries).where(eq(expressionDistilleries.expressionId, target.id))).length).toBe(1);
    });
  });
});
