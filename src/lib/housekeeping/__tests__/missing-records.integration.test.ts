import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { bottles, brands, categories, expressionReleases, expressions, housekeepingDismissals, stores, users } from "@/db/schema";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("missing details of labels and bottles against a real database", () => {
  let db: typeof import("@/db").db;
  let q: typeof import("@/lib/housekeeping/missing-queries");
  let r: typeof import("@/lib/housekeeping/missing-record-queries");
  let dismissals: typeof import("@/lib/housekeeping/dismissals");
  let owner: number;
  let other: number;
  const cat: Record<string, number> = {};
  let n = 0;
  const mine = { brands: [] as number[], labels: [] as number[], bottles: [] as number[], stores: [] as number[] };
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const brand = async (ownerId = owner) => {
    const name = `Mr Brand ${++n}`;
    const [row] = await db.insert(brands).values({ ownerId, name, slug: slug(`${name}-${ownerId}`) }).returning();
    mine.brands.push(row!.id);
    return row!;
  };
  /** A label of the given category slug, by default with an MSRP and proof so only the field under test is missing. */
  const label = async (brandId: number, category: string, extra: Partial<typeof expressions.$inferInsert> = {}, ownerId = owner) => {
    const name = `Mr Label ${++n}`;
    const [row] = await db
      .insert(expressions)
      .values({ ownerId, brandId, categoryId: cat[category]!, name, slug: slug(`${name}-${brandId}`), msrp: "40", proof: "90", ageYears: "4", ...extra })
      .returning();
    mine.labels.push(row!.id);
    return row!;
  };
  const bottle = async (expressionId: number, extra: Partial<typeof bottles.$inferInsert> = {}, ownerId = owner) => {
    const [row] = await db.insert(bottles).values({ ownerId, expressionId, pricePaid: "50", storeId: shopId, dateAcquired: "2024-01-01", ...extra }).returning();
    mine.bottles.push(row!.id);
    return row!;
  };
  let shopId: number;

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
    const [shop] = await db.insert(stores).values({ ownerId: owner, name: "Mr Shop", slug: "mr-shop" }).returning();
    shopId = shop!.id;
    mine.stores.push(shop!.id);
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(housekeepingDismissals).where(inArray(housekeepingDismissals.ownerId, [owner, other]));
    if (mine.bottles.length) await db.delete(bottles).where(inArray(bottles.id, mine.bottles));
    if (mine.labels.length) await db.delete(expressions).where(inArray(expressions.id, mine.labels));
    if (mine.brands.length) await db.delete(brands).where(inArray(brands.id, mine.brands));
    if (mine.stores.length) await db.delete(stores).where(inArray(stores.id, mine.stores));
  });

  const labelGap = async (field: "msrp" | "proof" | "age", ownerId = owner) => new Set(await r.labelGapIds(ownerId, field));
  const bottleGap = async (field: "price" | "store" | "date", ownerId = owner) => new Set(await r.bottleGapIds(ownerId, field));

  describe("labels", () => {
    it("lists a label with no MSRP and one with no proof, never one that has them, another account's, or one left blank", async () => {
      const home = await brand();
      const noMsrp = await label(home.id, "bourbon", { msrp: null });
      const noProof = await label(home.id, "bourbon", { proof: null });
      const complete = await label(home.id, "bourbon");
      const theirs = await label((await brand(other)).id, "bourbon", { msrp: null, proof: null }, other);
      expect((await labelGap("msrp")).has(noMsrp.id)).toBe(true);
      expect((await labelGap("msrp")).has(complete.id)).toBe(false);
      expect((await labelGap("msrp")).has(noProof.id)).toBe(false);
      expect((await labelGap("proof")).has(noProof.id)).toBe(true);
      expect((await labelGap("msrp")).has(theirs.id)).toBe(false);
      expect((await labelGap("msrp", other)).has(theirs.id)).toBe(true);
      await dismissals.dismiss(owner, "missing:labels:msrp", String(noMsrp.id));
      expect((await labelGap("msrp")).has(noMsrp.id)).toBe(false);
      // Left blank for MSRP does not hide a missing proof.
      const both = await label(home.id, "bourbon", { msrp: null, proof: null });
      await dismissals.dismiss(owner, "missing:labels:msrp", String(both.id));
      expect((await labelGap("proof")).has(both.id)).toBe(true);
    });

    it("a label whose vintages all carry the value is not missing it; one vintage without it, or none at all, is", async () => {
      const home = await brand();
      const covered = await label(home.id, "bourbon", { msrp: null });
      await db.insert(expressionReleases).values([
        { expressionId: covered.id, name: "2023", position: 0, msrp: "70" },
        { expressionId: covered.id, name: "2024", position: 1, msrp: "75" },
      ]);
      const partial = await label(home.id, "bourbon", { msrp: null });
      await db.insert(expressionReleases).values([
        { expressionId: partial.id, name: "2023", position: 0, msrp: "70" },
        { expressionId: partial.id, name: "2024", position: 1 },
      ]);
      const none = await label(home.id, "bourbon", { msrp: null });
      const gap = await labelGap("msrp");
      expect(gap.has(covered.id)).toBe(false);
      expect(gap.has(partial.id)).toBe(true);
      expect(gap.has(none.id)).toBe(true);
      // A vintage that has a price but no proof leaves proof missing.
      const noProof = await label(home.id, "bourbon", { proof: null });
      await db.insert(expressionReleases).values({ expressionId: noProof.id, name: "2024", position: 0, msrp: "70" });
      expect((await labelGap("proof")).has(noProof.id)).toBe(true);
      // Age given only on the vintages covers the label's blank age.
      const aged = await label(home.id, "bourbon", { ageYears: null });
      await db.insert(expressionReleases).values({ expressionId: aged.id, name: "2024", position: 0, ageMonths: 18 });
      expect((await labelGap("age")).has(aged.id)).toBe(false);
    });

    it("asks for an age only where the label form does, and never when one is given or it is marked NAS", async () => {
      const home = await brand();
      const bourbon = await label(home.id, "bourbon", { ageYears: null });
      const withYears = await label(home.id, "bourbon");
      const withStatement = await label(home.id, "bourbon", { ageYears: null, ageStatement: "Aged 4 Years" });
      const spaces = await label(home.id, "bourbon", { ageYears: null, ageStatement: "   " });
      const nas = await label(home.id, "bourbon", { ageYears: null, isNas: true });
      const monthsOnly = await label(home.id, "bourbon", { ageYears: null, ageMonths: 30 });
      const vodka = await label(home.id, "vodka", { ageYears: null });
      const plainGin = await label(home.id, "gin", { ageYears: null });
      const agedGin = await label(home.id, "gin", { ageYears: null, isAgedGin: true });
      const plainRum = await label(home.id, "rum", { ageYears: null });
      const agedRum = await label(home.id, "rum", { ageYears: null, isAged: true });
      const gap = await labelGap("age");
      for (const asked of [bourbon, spaces, agedGin, agedRum]) expect(gap.has(asked.id), `asked ${asked.name}`).toBe(true);
      for (const notAsked of [withYears, withStatement, nas, monthsOnly, vodka, plainGin, plainRum]) expect(gap.has(notAsked.id), `not asked ${notAsked.name}`).toBe(false);
    });

    it("never asks a solera rum for an age, and checks one record with the same rule as the whole queue", async () => {
      const home = await brand();
      const solera = await label(home.id, "rum", { ageYears: null, isAged: true, isSolera: true });
      const withRange = await label(home.id, "rum", { ageYears: null, isAged: true, isSolera: true, soleraLowYears: "5", soleraHighYears: "12" });
      const aged = await label(home.id, "rum", { ageYears: null, isAged: true });
      const gap = await labelGap("age");
      expect(gap.has(solera.id)).toBe(false);
      expect(gap.has(withRange.id)).toBe(false);
      expect(gap.has(aged.id)).toBe(true);
      // One record asked alone gives the same answer as the queue.
      expect(await r.labelGapIds(owner, "age", aged.id)).toEqual([aged.id]);
      expect(await r.labelGapIds(owner, "age", solera.id)).toEqual([]);
      const complete = await label(home.id, "bourbon");
      expect(await r.labelGapIds(owner, "msrp", complete.id)).toEqual([]);
      const none = await label(home.id, "bourbon", { msrp: null });
      expect(await r.labelGapIds(owner, "msrp", none.id)).toEqual([none.id]);
      // Another account's record is never found, even by id.
      expect(await r.labelGapIds(other, "msrp", none.id)).toEqual([]);
      expect(await q.stillLacking(owner, "labels", "msrp", none.id)).toEqual({ country: null });
    });

    it("lists in brand, name and id order, counts a record missing two things once on its tab, and pages with what each has", async () => {
      const home = await brand();
      const bare = await label(home.id, "bourbon", { msrp: null, proof: null, ageYears: null });
      await bottle(bare.id);
      const before = await q.countMissing(owner);
      await label(home.id, "bourbon", { msrp: null });
      const after = await q.countMissing(owner);
      expect(after["labels:msrp"]! - before["labels:msrp"]!).toBe(1);
      expect(after["labels"]! - before["labels"]!).toBe(1);
      const rows = await q.listMissing(owner, "labels", "msrp", 0, 500);
      const ours = rows.filter((row) => row.name.startsWith("Mr Brand"));
      expect(ours.map((row) => row.name)).toEqual([...ours.map((row) => row.name)].sort((a, b) => a.localeCompare(b)));
      expect(ours.find((row) => row.id === bare.id)).toMatchObject({ meta: "Bourbon · 1 bottle" });
      expect(after["labels:msrp"]).toBe((await q.listMissing(owner, "labels", "msrp", 0, 5000)).length);
      expect(await q.listMissing(owner, "labels", "msrp", 100000, 8)).toEqual([]);
    });
  });

  describe("bottles", () => {
    it("asks for a price and a store of a bought bottle only, and a date of every bottle in the collection", async () => {
      const home = await brand();
      const lab = await label(home.id, "bourbon");
      const bought = await bottle(lab.id, { pricePaid: null, storeId: null });
      const allocated = await bottle(lab.id, { pricePaid: null, storeId: null, acquisition: "allocation" });
      const gift = await bottle(lab.id, { pricePaid: null, storeId: null, acquisition: "gift", dateAcquired: null });
      const trade = await bottle(lab.id, { pricePaid: null, storeId: null, acquisition: "trade" });
      const complete = await bottle(lab.id);
      const price = await bottleGap("price");
      const store = await bottleGap("store");
      for (const asked of [bought, allocated]) {
        expect(price.has(asked.id)).toBe(true);
        expect(store.has(asked.id)).toBe(true);
      }
      for (const notAsked of [gift, trade, complete]) {
        expect(price.has(notAsked.id)).toBe(false);
        expect(store.has(notAsked.id)).toBe(false);
      }
      const date = await bottleGap("date");
      expect(date.has(gift.id)).toBe(true); // a gift still has a date
      expect(date.has(complete.id)).toBe(false);
    });

    it("leaves out wishlist and sampled bottles and other accounts', and what the owner left blank", async () => {
      const home = await brand();
      const lab = await label(home.id, "bourbon");
      const wish = await bottle(lab.id, { pricePaid: null, status: "wishlist" });
      const sample = await bottle(lab.id, { pricePaid: null, status: "sampled" });
      const sold = await bottle(lab.id, { pricePaid: null, status: "sold" });
      const theirs = await bottle((await label((await brand(other)).id, "bourbon", {}, other)).id, { pricePaid: null, storeId: null }, other);
      const price = await bottleGap("price");
      expect(price.has(wish.id)).toBe(false);
      expect(price.has(sample.id)).toBe(false);
      expect(price.has(sold.id)).toBe(true);
      expect(price.has(theirs.id)).toBe(false);
      await dismissals.dismiss(owner, "missing:bottles:price", String(sold.id));
      expect((await bottleGap("price")).has(sold.id)).toBe(false);
    });

    it("names a bottle by its label, says how it was acquired, and checks who owns it", async () => {
      const home = await brand();
      const lab = await label(home.id, "bourbon");
      const picked = await bottle(lab.id, { pricePaid: null, sizeMl: 750, batch: "B22", pickName: "Store Pick" });
      const [row] = await q.listMissing(owner, "bottles", "price", 0, 500).then((rows) => rows.filter((item) => item.id === picked.id));
      expect(row).toMatchObject({ name: `${home.name} ${lab.name}`, acquisition: "purchase" });
      expect(row!.meta).toContain("750 ml");
      expect(row!.meta).toContain("batch B22");
      expect(row!.meta).toContain("Store Pick");
      expect(await q.missingBelongsTo(owner, "bottles", picked.id)).toBe(true);
      expect(await q.missingBelongsTo(other, "bottles", picked.id)).toBe(false);
      expect(await q.missingBelongsTo(owner, "labels", lab.id)).toBe(true);
      expect(await q.stillLacking(owner, "bottles", "price", picked.id)).toEqual({ country: null });
      expect(await q.stillLacking(owner, "bottles", "store", picked.id)).toBeNull(); // it has a store
      await db.update(bottles).set({ pricePaid: "60" }).where(eq(bottles.id, picked.id));
      expect(await q.stillLacking(owner, "bottles", "price", picked.id)).toBeNull();
      expect(await r.storeOptions(owner)).toEqual(expect.arrayContaining([{ id: shopId, name: "Mr Shop" }]));
    });
  });
});
