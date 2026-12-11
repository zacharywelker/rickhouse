import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

describe.skipIf(!url)("region queries on the list page", () => {
  let connection: Db;
  let fixture: Fixtures;
  let owner: number;
  let other: number;
  let getPlaceRegions: typeof import("../place-regions").getPlaceRegions;
  let placeCounts: typeof import("../points").placeCounts;

  beforeAll(async () => {
    connection = await connect();
    fixture = fixtures(connection);
    owner = await fixture.mkUser();
    other = await fixture.mkUser();
    ({ getPlaceRegions } = await import("../place-regions"));
    ({ placeCounts } = await import("../points"));

    const insert = (who: number, name: string, city: string | null, state: string | null, country: string | null,
      online = false, pinned = false) => connection.sql(
      `INSERT INTO stores (owner_id, name, slug, city, state, country, is_online, latitude, longitude)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      who, name, name.toLowerCase().replaceAll(" ", "-"), city, state, country, online, pinned ? 38.2 : null, pinned ? -85.8 : null,
    );

    await insert(owner, "First Kentucky", null, "Kentucky", null);
    await insert(owner, "Second Kentucky", " \t ", "KY", "USA");
    await insert(owner, "Country Only", null, null, "Scotland");
    await insert(owner, "Unmatched Shop", null, "Speyside", "Scotland");
    await insert(owner, "City Shop", "Louisville", "Kentucky", "USA", false, true);
    await insert(owner, "Waiting Shop", "Frankfort", "Kentucky", "USA");
    await insert(owner, "Pinned Region", null, "Kentucky", "USA", false, true);
    await insert(owner, "Blank Shop", null, null, null);
    await insert(owner, "Online Shop", null, "Kentucky", "USA", true);
    await insert(other, "Other Kentucky", null, "Kentucky", "USA");
    await insert(other, "Other Unmatched", null, "Speyside", "Scotland");
  });

  afterAll(async () => {
    if (connection) {
      await fixture.cleanup();
      await connection.end();
    }
  });

  it("returns only the account's shapes and unmatched records, and leaves pinned rows out of shading", async () => {
    const result = await getPlaceRegions("stores", owner);
    expect(result.regions.map(({ key, count, records }) => ({ key, count, names: records.map(({ name }) => name) }))).toEqual([
      { key: "nation:Scotland", count: 1, names: ["Country Only"] },
      { key: "region:US-KY", count: 2, names: ["First Kentucky", "Second Kentucky"] },
    ]);
    expect(result.unmatched).toEqual([
      expect.objectContaining({ name: "Unmatched Shop", href: "/stores/unmatched-shop", place: "Speyside" }),
    ]);
    expect(result.shadedRows).toBe(3);

    const otherResult = await getPlaceRegions("stores", other);
    expect(otherResult.regions[0]?.records.map(({ name }) => name)).toEqual(["Other Kentucky"]);
    expect(otherResult.unmatched.map(({ name }) => name)).toEqual(["Other Unmatched"]);
  });

  it("adds only matched, unpinned regions to the located count", async () => {
    expect(await placeCounts("stores", owner)).toEqual({ total: 8, pinned: 2, pinnable: 1, shaded: 3 });
    expect(await placeCounts("stores", other)).toEqual({ total: 2, pinned: 0, pinnable: 0, shaded: 1 });
  });
});
