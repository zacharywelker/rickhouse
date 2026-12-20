import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: TOURNAMENT_TEST_DATABASE_URL must name a throwaway migrated database (name contains test/proto/scratch/tourney). */
describe.skipIf(!url)("field guide shelf, siblings and opinion, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let label: number;
  let a: number;
  let b: number;
  let foreign: number;
  let store: typeof import("@/lib/field-guide/store");

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    const cat = await fx.mkCategories();
    owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    label = await fx.mkLabel(owner, cat.whiskey, "Guide Reserve", { distillery: "Solo", finishes: ["Sherry", "Port"], ageYears: 6 });
    const foreignLabel = await fx.mkLabel(stranger, cat.whiskey, "Foreign Reserve");
    a = await fx.mkBottle(owner, label, { pickName: "Store Pick" });
    b = await fx.mkBottle(owner, label);
    foreign = await fx.mkBottle(stranger, foreignLabel);
    await m.sql(`UPDATE bottles SET barrel_number = '12', price_paid = 49.5, fill_pct = 60, is_open = true, status = 'open' WHERE id = $1`, a);
    const [mash] = await m.sql<{ id: number }>(`INSERT INTO mashbills (owner_id) VALUES ($1) RETURNING id`, owner);
    await m.sql(
      `INSERT INTO mashbill_grains (mashbill_id, grain, percent, position) VALUES ($1,'corn',70,0), ($1,'rye',20,1), ($1,'malted barley',10,2)`,
      mash!.id,
    );
    await m.sql(`INSERT INTO expression_mashbills (expression_id, mashbill_id) VALUES ($1, $2)`, label, mash!.id);
    await m.sql(
      `INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, rating, nose, palate, finish) VALUES ($1, $2, $3, 8, 'vanilla', 'oak', 'long')`,
      owner, label, a,
    );
    store = await import("@/lib/field-guide/store");
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("returns components with numeric grains, finishes, age and price, and only the owner's bottles", async () => {
    const shelf = await store.fieldGuideShelf(owner);
    expect(shelf.map((s) => s.id).sort()).toEqual([a, b].sort());
    expect(shelf.some((s) => s.id === foreign)).toBe(false);
    const first = shelf.find((s) => s.id === a)!;
    expect(first.components).toHaveLength(1);
    const grains = first.components[0]!.grains!;
    expect(grains.map((g) => typeof g.percent)).toEqual(["number", "number", "number"]);
    expect(grains.reduce((s, g) => s + g.percent, 0)).toBe(100);
    expect(first.components[0]!.distilleryId).not.toBeNull();
    expect(first.finishIds).toHaveLength(2);
    expect(first.ageMonths).toEqual({ min: 72, max: 72 });
    expect(first.pricePaid).toBe(49.5);
    expect(shelf.find((s) => s.id === b)!.pricePaid).toBeNull();
  });

  it("gives grains null, never an empty list, for a component with no recipe data", async () => {
    const cat = await fx.mkCategories();
    const plain = await fx.mkLabel(owner, cat.whiskey, "No Recipe", { style: "High Rye" });
    const bottle = await fx.mkBottle(owner, plain);
    const got = (await store.fieldGuideShelf(owner)).find((s) => s.id === bottle)!;
    expect(got.components).toEqual([{ distilleryId: null, grains: null }]);
    expect(got.ageMonths).toBeNull();
  });

  it("keeps a recorded distillery as a component with unknown grains when the label has no mashbill", async () => {
    const cat = await fx.mkCategories();
    const only = await fx.mkLabel(owner, cat.whiskey, "Distillery Only", { distillery: "Lone" });
    const bottle = await fx.mkBottle(owner, only);
    const got = (await store.fieldGuideShelf(owner)).find((s) => s.id === bottle)!;
    expect(got.components).toHaveLength(1);
    expect(got.components[0]!.distilleryId).not.toBeNull();
    expect(got.components[0]!.grains).toBeNull();
    expect((await store.fieldGuideFocus(owner, bottle))!.components).toEqual(got.components);
  });

  it("lists every sibling bottle of the label with its pick facts", async () => {
    const sibs = await store.siblingBottles(owner, label);
    expect(sibs.map((s) => s.id)).toEqual([a, b].sort((x, y) => x - y));
    const open = sibs.find((s) => s.id === a)!;
    expect(open).toMatchObject({ pickName: "Store Pick", barrelNumber: "12", state: "open", fillPct: 60, pricePaid: 49.5 });
    expect(sibs.find((s) => s.id === b)!.state).toBe("sealed");
    expect(await store.siblingBottles(owner + 1_000_000, label)).toEqual([]);
  });

  it("carries nose, palate and finish on opinion notes", async () => {
    const { notes } = await store.fieldGuideOpinion(owner, label);
    expect(notes[0]).toMatchObject({ nose: "vanilla", palate: "oak", finish: "long" });
  });
});
