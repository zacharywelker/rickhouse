import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { mashbillGrains, mashbills, users } from "@/db/schema";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("mashbill styles against a real database", () => {
  let db: typeof import("@/db").db;
  let backfill: typeof import("../backfill").backfillMashbillStyles;
  let owner: number;
  const made: number[] = [];

  const recipe = async (values: Partial<typeof mashbills.$inferInsert>, grains: Array<[string, string]>) => {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(mashbills).values({ ownerId: owner, ...values }).returning({ id: mashbills.id });
      await tx.insert(mashbillGrains).values(grains.map(([grain, percent], position) => ({ mashbillId: row!.id, grain, percent, position })));
      return row!.id;
    });
    made.push(id);
    return id;
  };
  const read = async (id: number) => (await db.select().from(mashbills).where(eq(mashbills.id, id)))[0]!;

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_mashstyles_test") {
      throw new Error("Mashbill style integration tests require rickhouse_mashstyles_test");
    }
    process.env.SESSION_SECRET ??= "x".repeat(40);
    backfill = (await import("../backfill")).backfillMashbillStyles;
    ({ db } = await import("@/db"));
    const name = `ms-styles-${Date.now()}`;
    // Creating a user fires the trigger that seeds the five Generic mashbills.
    [{ id: owner }] = (await db.insert(users).values({ name, email: `${name}@example.test`, username: name }).returning({ id: users.id })) as [{ id: number }];
  });

  afterAll(async () => {
    if (!db) return;
    if (owner) await db.delete(users).where(eq(users.id, owner));
  });

  it("gives a new account's Generic mashbills their styles, picked", async () => {
    const rows = await db.select().from(mashbills).where(eq(mashbills.ownerId, owner));
    const got = Object.fromEntries(rows.filter((r) => r.isGeneric).map((r) => [r.name, [r.styleFamily, r.styleLevel, r.stylePicked]]));
    expect(got).toEqual({
      "High Rye": ["rye-recipe-bourbon", "high-rye", true],
      "Low Rye": ["rye-recipe-bourbon", "traditional-rye", true],
      Wheated: ["wheated-bourbon", null, true],
      "High Wheat": ["wheated-bourbon", "high-wheat", true],
      "Four Grain": ["four-grain-bourbon", null, true],
    });
  });

  it("calculates a row that has no family yet, and leaves picked and unknown rows alone", async () => {
    const fresh = await recipe({}, [["Corn", "75"], ["Rye", "21"], ["Malted Barley", "4"]]);
    const picked = await recipe({ styleFamily: "wheated-bourbon", styleLevel: "high-wheat", stylePicked: true }, [["Corn", "75"], ["Rye", "21"], ["Malted Barley", "4"]]);
    const unknown = await recipe({ styleFamily: "unknown" }, [["Corn", "75"], ["Rye", "21"], ["Malted Barley", "4"]]);

    expect(await backfill(db)).toBeGreaterThanOrEqual(1);
    expect(await read(fresh)).toMatchObject({ styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false });
    expect(await read(picked)).toMatchObject({ styleFamily: "wheated-bourbon", styleLevel: "high-wheat", stylePicked: true });
    expect(await read(unknown)).toMatchObject({ styleFamily: "unknown", styleLevel: null, stylePicked: false });

    expect(await backfill(db)).toBe(0);
    expect(await read(picked)).toMatchObject({ styleFamily: "wheated-bourbon", stylePicked: true });
    expect(await read(unknown)).toMatchObject({ styleFamily: "unknown" });
    expect(await db.select({ id: mashbills.id }).from(mashbills).where(inArray(mashbills.id, made))).toHaveLength(3);
  });
});
