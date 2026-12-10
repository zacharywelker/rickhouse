import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

const TABLES = ["stores", "cooperages", "distilleries", "companies"] as const;

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL (and DATABASE_URL) naming a throwaway migrated database. */
describe.skipIf(!url)("a pin belongs to its place: a place change clears it", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let registry: typeof import("../registry");

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    owner = await fx.mkUser();
    registry = await import("../registry");
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  const coords = async (table: string, id: number) =>
    (await m.sql<{ latitude: number | null; longitude: number | null }>(`SELECT latitude, longitude FROM ${table} WHERE id = $1`, id))[0]!;
  const pin = (table: string, id: number) => m.sql(`UPDATE ${table} SET latitude = 38.25, longitude = -85.76 WHERE id = $1`, id);

  for (const table of TABLES) {
    describe(table, () => {
      const save = (raw: Record<string, unknown>, id: number | null = null) => registry.RESOURCES[table].save(raw, id, owner);
      const here = { city: "Louisville", state: "KY", country: "USA" };

      async function pinned() {
        const created = await save({ name: `Pin ${table} ${Math.random().toString(36).slice(2, 8)}`, ...here });
        if (!created.ok) throw new Error(JSON.stringify(created));
        await pin(table, created.id);
        return created;
      }

      it("asks for a lookup when a row is made with a city", async () => {
        const created = await save({ name: `New ${table} ${Math.random().toString(36).slice(2, 8)}`, ...here });
        expect(created.ok && created.pin).toMatchObject({ city: "Louisville", state: "Kentucky" });
      });

      it("keeps the pin and asks for nothing when the place is unchanged", async () => {
        const created = await pinned();
        const [row] = await m.sql<{ name: string }>(`SELECT name FROM ${table} WHERE id = $1`, created.id);
        const again = await save({ name: row!.name, ...here }, created.id);
        expect(again.ok && again.pin).toBeFalsy();
        expect(await coords(table, created.id)).toEqual({ latitude: 38.25, longitude: -85.76 });
      });

      it("clears the pin and asks again when the city changes", async () => {
        const created = await pinned();
        const [row] = await m.sql<{ name: string }>(`SELECT name FROM ${table} WHERE id = $1`, created.id);
        const moved = await save({ name: row!.name, ...here, city: "Lexington" }, created.id);
        expect(moved.ok && moved.pin).toMatchObject({ city: "Lexington" });
        expect(await coords(table, created.id)).toEqual({ latitude: null, longitude: null });
      });

      it("clears the pin and asks for nothing when the city is removed", async () => {
        const created = await pinned();
        const [row] = await m.sql<{ name: string }>(`SELECT name FROM ${table} WHERE id = $1`, created.id);
        const moved = await save({ name: row!.name, ...here, city: "" }, created.id);
        expect(moved.ok && moved.pin).toBeFalsy();
        expect(await coords(table, created.id)).toEqual({ latitude: null, longitude: null });
      });
    });
  }

  it("an online store has no pin: turning Online on clears it and asks for nothing", async () => {
    const name = `Online ${Math.random().toString(36).slice(2, 8)}`;
    const created = await registry.RESOURCES.stores.save({ name, city: "Louisville", state: "KY", country: "USA" }, null, owner);
    if (!created.ok) throw new Error("setup");
    await pin("stores", created.id);
    const online = await registry.RESOURCES.stores.save({ name, city: "Louisville", state: "KY", country: "USA", isOnline: "on" }, created.id, owner);
    expect(online.ok && online.pin).toBeFalsy();
    expect(await coords("stores", created.id)).toEqual({ latitude: null, longitude: null });
  });

  it("a store switched back from Online asks for a lookup again, though its place text did not change", async () => {
    const name = `Back ${Math.random().toString(36).slice(2, 8)}`;
    const place = { name, city: "Louisville", state: "KY", country: "USA" };
    const created = await registry.RESOURCES.stores.save(place, null, owner);
    if (!created.ok) throw new Error("setup");
    await pin("stores", created.id);
    await registry.RESOURCES.stores.save({ ...place, isOnline: "on" }, created.id, owner);
    expect(await coords("stores", created.id)).toEqual({ latitude: null, longitude: null });
    const back = await registry.RESOURCES.stores.save(place, created.id, owner);
    expect(back.ok && back.pin).toMatchObject({ city: "Louisville", state: "Kentucky" });
  });

  it("undisclosed.ts clears a pin when it rewrites a same-name distillery's place", async () => {
    const { db } = await import("@/db");
    const { undisclosedDistilleryId } = await import("@/lib/expressions/undisclosed");
    // A row already called exactly the generated name, but with a different place, is adopted and moved to the new place.
    const [row] = await m.sql<{ id: number }>(
      `INSERT INTO distilleries (owner_id, name, slug, state, country, latitude, longitude) VALUES ($1, 'Undisclosed (Indiana)', $2, 'Kentucky', 'USA', 38.25, -85.76) RETURNING id`,
      owner,
      `undisclosed-indiana-${Math.random().toString(36).slice(2, 8)}`,
    );
    const id = await undisclosedDistilleryId(db, owner, { state: "Indiana", country: "USA" });
    expect(id).toBe(row!.id);
    const [moved] = await m.sql<{ state: string; latitude: number | null }>(`SELECT state, latitude FROM distilleries WHERE id = $1`, id);
    expect(moved).toMatchObject({ state: "Indiana", latitude: null });
  });
});
