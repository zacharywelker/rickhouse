import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("place columns: coordinates on four tables, a place on cooperages", () => {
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

  it("stores a cooperage's place, normalised", async () => {
    const saved = await registry.RESOURCES.cooperages.save({ name: "Place Barrel Co", city: "Louisville", state: "ky", country: "" }, null, owner);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const [row] = await m.sql<{ city: string; state: string; country: string | null }>(`SELECT city, state, country FROM cooperages WHERE id = $1`, saved.id);
    expect(row).toMatchObject({ city: "Louisville", state: "Kentucky", country: null });
  });

  for (const table of ["stores", "cooperages", "distilleries", "companies"]) {
    it(`${table}: coordinates are range-checked and come as a pair`, async () => {
      const name = `Coords ${table} ${Math.random().toString(36).slice(2, 8)}`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const insert = (lat: number | null, lng: number | null) =>
        m.sql(`INSERT INTO ${table} (owner_id, name, slug, latitude, longitude) VALUES ($1, $2, $3, $4, $5)`, owner, `${name} ${lat}`, `${slug}-${lat ?? "n"}-${lng ?? "n"}`, lat, lng);
      await expect(insert(91, 10)).rejects.toThrow();
      await expect(insert(10, 181)).rejects.toThrow();
      await expect(insert(10, null)).rejects.toThrow();
      await expect(insert(null, 10)).rejects.toThrow();
      await expect(insert(38.25, -85.76)).resolves.toBeDefined();
      await expect(insert(null, null)).resolves.toBeDefined();
    });
  }
});
