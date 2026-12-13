import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL (and DATABASE_URL) naming a throwaway migrated database. */
describe.skipIf(!url)("pinMissingBatch: pins the rows that have a city and no pin, a few at a time", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let other: number;
  let pinMissingBatch: typeof import("../pin-missing").pinMissingBatch;
  const tag = Math.random().toString(36).slice(2, 8);
  const looked: string[] = [];
  const geocode = async (place: { city: string }) => {
    looked.push(place.city);
    return place.city.startsWith("Nowhere") ? null : { lat: 38, lng: -85 };
  };

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    owner = await fx.mkUser();
    other = await fx.mkUser();
    ({ pinMissingBatch } = await import("../pin-missing"));
  });
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  let n = 0;
  let lost = 0;
  async function store(who: number, city: string | null, extra: { online?: boolean; pinned?: boolean } = {}) {
    n += 1;
    const name = `Batch ${tag} ${n}`;
    const [row] = await m.sql<{ id: number }>(
      `INSERT INTO stores (owner_id, name, slug, city, state, country, is_online, latitude, longitude) VALUES ($1, $2, $3, $4, 'Kentucky', 'USA', $5, $6, $7) RETURNING id`,
      who, name, `batch-${tag}-${n}`, city, extra.online ?? false, extra.pinned ? 1 : null, extra.pinned ? 2 : null,
    );
    return row!.id;
  }
  const pinnedIds = async (ids: number[]) =>
    (await m.sql<{ id: number }>(`SELECT id FROM stores WHERE id = ANY($1) AND latitude IS NOT NULL ORDER BY id`, ids)).map((r) => r.id);

  it("takes at most ten rows a call, and says how many are left", async () => {
    const ids: number[] = [];
    for (let i = 0; i < 12; i++) ids.push(await store(owner, `Town ${i}`));
    looked.length = 0;
    const first = await pinMissingBatch("stores", owner, [], { geocode });
    expect(first).toEqual({ pinned: 10, missed: [], remaining: 2 });
    expect(looked).toHaveLength(10);
    const second = await pinMissingBatch("stores", owner, [], { geocode });
    expect(second).toEqual({ pinned: 2, missed: [], remaining: 0 });
    expect(await pinnedIds(ids)).toEqual(ids);
  });

  it("reports a row the geocoder cannot find as missed, and does not look at it again when it is skipped", async () => {
    lost = await store(owner, "Nowhereville");
    looked.length = 0;
    const first = await pinMissingBatch("stores", owner, [], { geocode });
    expect(first).toMatchObject({ pinned: 0, missed: [{ id: lost, name: expect.stringContaining(`Batch ${tag}`), place: "Nowhereville, Kentucky" }], remaining: 0 });
    expect(looked).toEqual(["Nowhereville"]);
    looked.length = 0;
    const again = await pinMissingBatch("stores", owner, [lost], { geocode });
    expect(again).toEqual({ pinned: 0, missed: [], remaining: 0 });
    expect(looked).toEqual([]);
  });

  it("leaves alone online stores, rows with no city, rows already pinned and other accounts' rows", async () => {
    const online = await store(owner, "Webtown", { online: true });
    const noCity = await store(owner, null);
    const blankCity = await store(owner, " \t ");
    const done = await store(owner, "Donetown", { pinned: true });
    const theirs = await store(other, "Theirtown");
    looked.length = 0;
    // The row the earlier test could not find is still waiting; skip it, as the button would.
    const result = await pinMissingBatch("stores", owner, [lost], { geocode: async (place) => (looked.push(place.city), { lat: 1, lng: 2 }) });
    expect(result).toMatchObject({ pinned: 0, missed: [] });
    expect(looked).toEqual([]);
    expect(await pinnedIds([online, noCity, blankCity, theirs])).toEqual([]);
    expect(await pinnedIds([done])).toEqual([done]);
  });

  it("counts a geocoder that throws as a miss", async () => {
    const id = await store(owner, "Throwtown");
    const result = await pinMissingBatch("stores", owner, [lost], {
      geocode: async () => {
        throw new Error("boom");
      },
    });
    expect(result).toMatchObject({ pinned: 0, missed: [{ id, name: expect.stringContaining(`Batch ${tag}`), place: "Throwtown, Kentucky" }] });
  });
});
