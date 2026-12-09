import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";
import { brands, categories, distilleries, expressionDistilleries, expressionMashbills, expressions, housekeepingDismissals, mashbills, users } from "@/db/schema";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("labelGaps against a real database", () => {
  let db: typeof import("@/db").db;
  let gaps: typeof import("../incomplete");
  let dismissals: typeof import("@/lib/housekeeping/dismissals");
  let owner: number;
  let other: number;
  const cat: Record<string, number> = {};
  let n = 0;
  const mine = { brands: [] as number[], labels: [] as number[], distilleries: [] as number[], mashbills: [] as number[] };
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const complete = async (brandId: number, category: string, over: Partial<typeof expressions.$inferInsert> = {}, ownerId = owner) => {
    const name = `Gap Label ${++n}`;
    const [row] = await db
      .insert(expressions)
      .values({ ownerId, brandId, categoryId: cat[category]!, name, slug: slug(`${name}-${brandId}`), msrp: "40", proof: "90", ageYears: "4", photoPath: "p.jpg", ...over })
      .returning();
    mine.labels.push(row!.id);
    return row!;
  };
  const withLinks = async (id: number, ownerId = owner) => {
    const [d] = await db.insert(distilleries).values({ ownerId, name: `Gap Dist ${++n}`, slug: slug(`gap-dist-${n}-${ownerId}`), city: "Frankfort" }).returning();
    mine.distilleries.push(d!.id);
    await db.insert(expressionDistilleries).values({ expressionId: id, distilleryId: d!.id, position: 0 });
    const [m] = await db.insert(mashbills).values({ ownerId }).returning();
    mine.mashbills.push(m!.id);
    await db.insert(expressionMashbills).values({ expressionId: id, mashbillId: m!.id, position: 0 });
  };

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_labellist_test") throw new Error("These tests require rickhouse_labellist_test");
    process.env.SESSION_SECRET ??= "x".repeat(40);
    gaps = await import("../incomplete");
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

  it("reports each kind once, none for a complete label, and nothing from another owner", async () => {
    const mkBrand = async (ownerId = owner) => {
      const name = `Gap Brand ${++n}`;
      const [row] = await db.insert(brands).values({ ownerId, name, slug: slug(`${name}-${ownerId}`) }).returning();
      mine.brands.push(row!.id);
      return row!;
    };
    const home = await mkBrand();
    const whole = await complete(home.id, "bourbon");
    await withLinks(whole.id);
    const noPhoto = await complete(home.id, "bourbon", { photoPath: null });
    await withLinks(noPhoto.id);
    const noMsrp = await complete(home.id, "bourbon", { msrp: null });
    await withLinks(noMsrp.id);
    const noProof = await complete(home.id, "bourbon", { proof: null });
    await withLinks(noProof.id);
    const noAge = await complete(home.id, "bourbon", { ageYears: null });
    await withLinks(noAge.id);
    const noLinks = await complete(home.id, "bourbon");
    const noClass = await complete(home.id, "tequila");
    await withLinks(noClass.id);
    const theirs = await complete((await mkBrand(other)).id, "tequila", {}, other);

    const result = await gaps.labelGaps(owner);
    expect(result.has(whole.id)).toBe(false);
    expect(result.get(noPhoto.id)).toEqual(["photo"]);
    expect(result.get(noMsrp.id)).toEqual(["msrp"]);
    expect(result.get(noProof.id)).toEqual(["proof"]);
    expect(result.get(noAge.id)).toEqual(["age"]);
    expect([...(result.get(noLinks.id) ?? [])].sort()).toEqual(["distillery", "mashbill"]);
    expect(result.get(noClass.id)).toEqual(expect.arrayContaining(["fact"]));
    expect(result.has(theirs.id)).toBe(false);
  });

  it("leaves out a kind the owner marked Leave blank in Housekeeping", async () => {
    const name = `Gap Brand ${++n}`;
    const [b] = await db.insert(brands).values({ ownerId: owner, name, slug: slug(`${name}-${owner}`) }).returning();
    mine.brands.push(b!.id);
    const label = await complete(b!.id, "bourbon", { msrp: null });
    await withLinks(label.id);
    expect((await gaps.labelGaps(owner)).get(label.id)).toEqual(["msrp"]);
    await dismissals.dismiss(owner, "missing:labels:msrp", String(label.id));
    expect((await gaps.labelGaps(owner)).has(label.id)).toBe(false);
  });
});
