import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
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
      if (grains.length > 0) await tx.insert(mashbillGrains).values(grains.map(([grain, percent], position) => ({ mashbillId: row!.id, grain, percent, position })));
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
    const [{ name: connected }] = (await db.execute(sql`select current_database() as name`)) as unknown as [{ name: string }];
    if (connected !== "rickhouse_mashstyles_test") throw new Error(`Connected to ${connected}, not rickhouse_mashstyles_test`);
    const name = `ms-styles-${Date.now()}`;
    // Creating a user fires the trigger that seeds the five Generic mashbills.
    [{ id: owner }] = (await db.insert(users).values({ name, email: `${name}@example.test`, username: name }).returning({ id: users.id })) as [{ id: number }];
  });

  afterAll(async () => {
    if (!db) return;
    if (owner) await db.delete(users).where(eq(users.id, owner));
  });

  it("gives a new account's Generic mashbills their styles, picked", async () => {
    const rows = await db.select().from(mashbills).where(eq(mashbills.ownerId, owner)).orderBy(mashbills.id);
    expect(rows.filter((r) => r.isGeneric).map((r) => r.name)).toEqual(["High Rye", "Low Rye", "Wheated", "High Wheat", "Four Grain"]);
    const got = Object.fromEntries(rows.filter((r) => r.isGeneric).map((r) => [r.name, [r.styleFamily, r.styleLevel, r.stylePicked]]));
    expect(got).toEqual({
      "High Rye": ["rye-recipe-bourbon", "high-rye", true],
      "Low Rye": ["rye-recipe-bourbon", "traditional-rye", true],
      Wheated: ["wheated-bourbon", null, true],
      "High Wheat": ["wheated-bourbon", "high-wheat", true],
      "Four Grain": ["four-grain-bourbon", null, true],
    });
  });

  it("recalculates every unpicked row, and never touches a picked one", async () => {
    const r75 = [["Corn", "75"], ["Rye", "21"], ["Malted Barley", "4"]] as Array<[string, string]>;
    const fresh = await recipe({}, r75);
    const staleUnknown = await recipe({ styleFamily: "unknown" }, r75);
    // The rollback case: an old release edited the recipe and left the stored style behind.
    const stale = await recipe({ styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye" }, [["Corn", "100"]]);
    const picked = await recipe({ styleFamily: "wheated-bourbon", styleLevel: "high-wheat", stylePicked: true }, r75);
    const generic = await recipe({ isGeneric: true, name: "Ms Own Generic" }, []);

    const fields = async (id: number) => {
      const { styleFamily, styleLevel, stylePicked } = await read(id);
      return { styleFamily, styleLevel, stylePicked };
    };
    const expected = {
      [fresh]: { styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false },
      [staleUnknown]: { styleFamily: "rye-recipe-bourbon", styleLevel: "medium-rye", stylePicked: false },
      [stale]: { styleFamily: "corn", styleLevel: null, stylePicked: false },
      [picked]: { styleFamily: "wheated-bourbon", styleLevel: "high-wheat", stylePicked: true },
      [generic]: { styleFamily: "unknown", styleLevel: null, stylePicked: false },
    };

    // fresh, staleUnknown, stale and generic change; picked does not.
    expect(await backfill(db)).toBeGreaterThanOrEqual(4);
    for (const [id, want] of Object.entries(expected)) expect(await fields(Number(id)), id).toEqual(want);

    expect(await backfill(db)).toBe(0);
    for (const [id, want] of Object.entries(expected)) expect(await fields(Number(id)), id).toEqual(want);
    expect(await db.select({ id: mashbills.id }).from(mashbills).where(inArray(mashbills.id, made))).toHaveLength(5);
  });
});
