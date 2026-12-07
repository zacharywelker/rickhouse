import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));

/** Opt-in: TOURNAMENT_TEST_DATABASE_URL must name a throwaway migrated database. */
describe.skipIf(!url)("loadBottleVariants, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let pick: number;
  let plain: number;
  let foreign: number;
  let loadBottleVariants: typeof import("@/lib/nav-search/journal-pick-load").loadBottleVariants;
  let loadPickPhotos: typeof import("@/lib/nav-search/journal-pick-load").loadPickPhotos;
  let label: number;
  let foreignLabel: number;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    const cat = await fx.mkCategories();
    owner = await fx.mkUser();
    const stranger = await fx.mkUser();
    label = await fx.mkLabel(owner, cat.whiskey, "Picker Reserve");
    foreignLabel = await fx.mkLabel(stranger, cat.whiskey, "Foreign Reserve");
    pick = await fx.mkBottle(owner, label);
    plain = await fx.mkBottle(owner, label);
    foreign = await fx.mkBottle(stranger, foreignLabel);
    await m.sql(
      `UPDATE bottles SET is_single_barrel_pick = true, picked_by = $1, barrel_number = $2 WHERE id = $3`,
      "Binny's", "12", pick,
    );
    ({ loadBottleVariants, loadPickPhotos } = await import("@/lib/nav-search/journal-pick-load"));
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("describes a private selection using its picker and barrel number", async () => {
    expect((await loadBottleVariants(owner)).get(pick)).toBe("Binny's pick · Barrel 12");
  });

  it("includes a plain bottle as Standard even without a release", async () => {
    expect((await loadBottleVariants(owner)).get(plain)).toBe("Standard");
  });

  it("excludes another owner's bottle", async () => {
    const variants = await loadBottleVariants(owner);
    expect(variants.has(foreign)).toBe(false);
    expect([...variants.keys()].sort((a, b) => a - b)).toEqual([pick, plain].sort((a, b) => a - b));
  });

  it("gives a bottle its own photo, else its label's, and never another owner's", async () => {
    await m.sql(`UPDATE expressions SET photo_thumb_path = $1 WHERE id = $2`, "labels/thumbs/mine.webp", label);
    await m.sql(`UPDATE expressions SET photo_thumb_path = $1 WHERE id = $2`, "labels/thumbs/theirs.webp", foreignLabel);
    await m.sql(`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES ($1, $2, $3, true)`, pick, "bottles/own.png", "bottles/thumbs/own.webp");
    const photos = await loadPickPhotos(owner);
    expect(photos.bottles.get(pick)).toBe("bottles/thumbs/own.webp");
    expect(photos.bottles.get(plain)).toBe("labels/thumbs/mine.webp");
    expect(photos.labels.get(label)).toBe("labels/thumbs/mine.webp");
    expect(photos.labels.has(foreignLabel)).toBe(false);
    expect(photos.bottles.has(foreign)).toBe(false);
  });
});
