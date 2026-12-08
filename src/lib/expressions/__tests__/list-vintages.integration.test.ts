import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";
import { bottles, brands, categories, expressionReleases, expressions, users } from "@/db/schema";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("vintageRowsFor against a real database", () => {
  let db: typeof import("@/db").db;
  let v: typeof import("../list-vintages");
  let owner: number;
  let other: number;
  const mine = { brands: [] as number[], labels: [] as number[], bottles: [] as number[] };
  let label = 0;
  let theirs = 0;

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_labellist_test") throw new Error("These tests require rickhouse_labellist_test");
    process.env.SESSION_SECRET ??= "x".repeat(40);
    v = await import("../list-vintages");
    ({ db } = await import("@/db"));
    const accounts = await db.select().from(users).where(inArray(users.username, ["admin", "member"]));
    owner = accounts.find((row) => row.username === "admin")!.id;
    other = accounts.find((row) => row.username === "member")!.id;
    const bourbon = (await db.select().from(categories)).find((c) => c.slug === "bourbon")!.id;
    const mk = async (ownerId: number, name: string) => {
      const [b] = await db.insert(brands).values({ ownerId, name: `Vint ${name}`, slug: `vint-${name}-${ownerId}-${Date.now()}` }).returning();
      mine.brands.push(b!.id);
      const [e] = await db
        .insert(expressions)
        .values({ ownerId, brandId: b!.id, categoryId: bourbon, name, slug: `vint-${name}-${Date.now()}`, proof: "100", msrp: "50", isCaskStrength: true, ageYears: "6" })
        .returning();
      mine.labels.push(e!.id);
      return e!.id;
    };
    label = await mk(owner, "Six Vintages");
    theirs = await mk(other, "Theirs");
    await db.insert(expressionReleases).values(
      Array.from({ length: 6 }, (_, i) => ({
        expressionId: label, name: `Batch ${i + 1}`, position: i, notes: i === 0 ? "First run" : null,
        ...(i === 0 ? { proof: "121.4", ageYears: "7", msrp: "89.99" } : {}),
      })),
    );
    await db.insert(expressionReleases).values({ expressionId: theirs, name: "Their Batch", position: 0 });
    const [b] = await db.insert(bottles).values({ ownerId: owner, expressionId: label, pricePaid: "123.45" }).returning();
    mine.bottles.push(b!.id);
  });

  afterAll(async () => {
    if (!db) return;
    if (mine.bottles.length) await db.delete(bottles).where(inArray(bottles.id, mine.bottles));
    if (mine.labels.length) await db.delete(expressions).where(inArray(expressions.id, mine.labels));
    if (mine.brands.length) await db.delete(brands).where(inArray(brands.id, mine.brands));
  });

  it("returns four vintages in order and counts the rest", async () => {
    const { rows, more } = await v.vintageRowsFor(owner, label);
    expect(rows.map((r) => r.name)).toEqual(["Batch 1", "Batch 2", "Batch 3", "Batch 4"]);
    expect(more).toBe(2);
  });

  it("gives each vintage the label's Details with that vintage's age, and inherits blanks", async () => {
    const { rows } = await v.vintageRowsFor(owner, label);
    expect(rows[0]!.detailsText).toBe("Cask Strength · 7 yr");
    expect(rows[1]!.detailsText).toBe("Cask Strength · 6 yr");
    expect(rows[0]!.note).toBe("First run");
    expect(rows[1]!.note).toBeNull();
    expect(rows[0]!.proofText).toBe("121.4");
    expect(rows[1]!.proofText).toBe("100");
    expect(rows[1]!.msrpText).toBe("$50.00");
  });

  it("marks overrides only where the vintage sets its own value", async () => {
    const { rows } = await v.vintageRowsFor(owner, label);
    expect(rows[0]!.overrides).toEqual({ proof: true, msrp: true });
    expect(rows[1]!.overrides).toEqual({ proof: false, msrp: false });
  });

  it("carries no bottle information", async () => {
    const { rows } = await v.vintageRowsFor(owner, label);
    expect(JSON.stringify(rows)).not.toMatch(/123\.45|pricePaid|bottle/i);
  });

  it("returns nothing for a label that is not the caller's, or does not exist", async () => {
    expect(await v.vintageRowsFor(owner, theirs)).toEqual({ rows: [], more: 0 });
    expect(await v.vintageRowsFor(owner, 2147483000)).toEqual({ rows: [], more: 0 });
  });
});
