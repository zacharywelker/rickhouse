import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in, like the tournament integration tests: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("label bottles against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let labelBottles: typeof import("../queries").labelBottles;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    ({ labelBottles } = await import("../queries"));
  });

  afterAll(async () => {
    if (m) {
      try {
        await fx.cleanup();
      } finally {
        await m.end();
      }
    }
  });

  it("labelBottles returns only this owner's bottles of the label, newest first, with the store's name", async () => {
    const cat = await fx.mkCategories();
    const owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    const label = await fx.mkLabel(owner, cat.whiskey, "Tab label");
    const otherLabel = await fx.mkLabel(owner, cat.whiskey, "Other label");
    const strangerLabel = await fx.mkLabel(stranger, cat.whiskey, "Tab label");
    const older = await fx.mkBottle(owner, label);
    const newer = await fx.mkBottle(owner, label, { pickName: "K&L Pick" });
    await fx.mkBottle(owner, otherLabel);
    await fx.mkBottle(stranger, strangerLabel);

    const [store] = await m.sql<{ id: number }>(
      `INSERT INTO stores (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
      owner, "Total Wine, Louisville", "total-wine-louisville",
    );
    await m.sql(
      `UPDATE bottles SET store_id = $1, price_paid = $2, barrel_number = $3, batch = $4 WHERE id = $5 AND owner_id = $6`,
      store!.id, "59.99", "6120", "B1", newer, owner,
    );

    expect(await labelBottles(label, owner)).toEqual([
      { id: newer, pickName: "K&L Pick", barrelNumber: "6120", batch: "B1", storeName: "Total Wine, Louisville", pricePaid: "59.99" },
      { id: older, pickName: null, barrelNumber: null, batch: null, storeName: null, pricePaid: null },
    ]);
    expect(await labelBottles(strangerLabel, owner)).toEqual([]);
  });
});
