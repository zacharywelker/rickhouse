import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL (and DATABASE_URL) naming a throwaway migrated database. */
describe.skipIf(!url)("place points and counts", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let other: number;
  let points: typeof import("../points");
  const tag = Math.random().toString(36).slice(2, 8);

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    owner = await fx.mkUser();
    other = await fx.mkUser();
    points = await import("../points");
    const store = (who: number, name: string, city: string | null, online: boolean, lat: number | null, lng: number | null) =>
      m.sql(
        `INSERT INTO stores (owner_id, name, slug, city, state, country, is_online, latitude, longitude) VALUES ($1, $2, $3, $4, 'Kentucky', 'USA', $5, $6, $7)`,
        who, `${name} ${tag}`, `${name.toLowerCase().replace(/ /g, "-")}-${tag}`, city, online, lat, lng,
      );
    await store(owner, "Pinned One", "Louisville", false, 38.25, -85.76);
    await store(owner, "Pinned Two", "Lexington", false, 38.04, -84.5);
    await store(owner, "Missing Pin", "Frankfort", false, null, null);
    await store(owner, "No City", null, false, null, null);
    await store(owner, "Web Shop", null, true, 38.2, -85.8);
    await store(other, "Someone Elses", "Bardstown", false, 37.8, -85.4);
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("lists only this account's pinned rows, with the page each one links to", async () => {
    const list = await points.getPlacePoints("stores", owner);
    expect(list.map((p) => p.name)).toEqual([`Pinned One ${tag}`, `Pinned Two ${tag}`]);
    expect(list[0]).toMatchObject({ href: `/stores/pinned-one-${tag}`, lat: 38.25, lng: -85.76 });
  });

  it("finds one row's point, or null for an unpinned row or someone else's", async () => {
    const [pinned] = await m.sql<{ id: number }>(`SELECT id FROM stores WHERE owner_id = $1 AND name = $2`, owner, `Pinned One ${tag}`);
    const [missing] = await m.sql<{ id: number }>(`SELECT id FROM stores WHERE owner_id = $1 AND name = $2`, owner, `Missing Pin ${tag}`);
    expect(await points.getPlacePoint("stores", pinned!.id, owner)).toMatchObject({ lat: 38.25 });
    expect(await points.getPlacePoint("stores", missing!.id, owner)).toBeNull();
    expect(await points.getPlacePoint("stores", pinned!.id, other)).toBeNull();
  });

  it("counts rows, leaving online stores out of all map counts", async () => {
    expect(await points.placeCounts("stores", owner)).toEqual({ total: 4, pinned: 2, pinnable: 1, shaded: 1 });
    expect(await points.placeCounts("stores", other)).toEqual({ total: 1, pinned: 1, pinnable: 0, shaded: 0 });
  });
});
