import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL (and DATABASE_URL) naming a throwaway migrated database. */
describe.skipIf(!url)("pinRow: one conditional write", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let other: number;
  let pinRow: typeof import("../pin").pinRow;
  const louisville = { city: "Louisville", state: "Kentucky", country: "USA" };
  const found = { geocode: async () => ({ lat: 38.25, lng: -85.76 }) };

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    owner = await fx.mkUser();
    other = await fx.mkUser();
    ({ pinRow } = await import("../pin"));
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  async function mkStore(extra = "") {
    const name = `Pin Store ${Math.random().toString(36).slice(2, 8)}`;
    const [row] = await m.sql<{ id: number }>(
      `INSERT INTO stores (owner_id, name, slug, city, state, country ${extra ? ", latitude, longitude" : ""}) VALUES ($1, $2, $3, 'Louisville', 'Kentucky', 'USA' ${extra ? ", 1, 2" : ""}) RETURNING id`,
      owner,
      name,
      name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    );
    return row!.id;
  }
  const coords = async (id: number) => (await m.sql<{ latitude: number | null; longitude: number | null }>(`SELECT latitude, longitude FROM stores WHERE id = $1`, id))[0]!;

  it("stores the point when the row still has the place that was looked up and no pin", async () => {
    const id = await mkStore();
    expect(await pinRow("stores", id, owner, louisville, found)).toBe(true);
    expect(await coords(id)).toEqual({ latitude: 38.25, longitude: -85.76 });
  });

  it("stores nothing when the place changed while the lookup ran", async () => {
    const id = await mkStore();
    expect(await pinRow("stores", id, owner, { ...louisville, city: "Lexington" }, found)).toBe(false);
    expect(await coords(id)).toEqual({ latitude: null, longitude: null });
  });

  it("keeps a pin that is already there", async () => {
    const id = await mkStore("pinned");
    expect(await pinRow("stores", id, owner, louisville, found)).toBe(false);
    expect(await coords(id)).toEqual({ latitude: 1, longitude: 2 });
  });

  it("does not touch another account's row", async () => {
    const id = await mkStore();
    expect(await pinRow("stores", id, other, louisville, found)).toBe(false);
    expect(await coords(id)).toEqual({ latitude: null, longitude: null });
  });

  it("stores nothing for a store that has been switched to Online since the lookup was asked for", async () => {
    const id = await mkStore();
    await m.sql(`UPDATE stores SET is_online = true WHERE id = $1`, id);
    expect(await pinRow("stores", id, owner, louisville, found)).toBe(false);
    expect(await coords(id)).toEqual({ latitude: null, longitude: null });
  });

  it("stores nothing when the geocoder finds nothing or fails", async () => {
    const id = await mkStore();
    expect(await pinRow("stores", id, owner, louisville, { geocode: async () => null })).toBe(false);
    expect(
      await pinRow("stores", id, owner, louisville, {
        geocode: async () => {
          throw new Error("boom");
        },
      }),
    ).toBe(false);
    expect(await coords(id)).toEqual({ latitude: null, longitude: null });
  });
});
