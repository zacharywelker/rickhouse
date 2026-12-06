import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));
let currentUser = { id: 0, role: "user" };
vi.mock("@/lib/auth", () => ({ requireSession: async () => currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("adminEditSpecAction against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let stranger: number;
  let brandId: number;
  let ingredientId: number;
  let juniperId: number | undefined;
  let adminEditSpecAction: typeof import("../actions").adminEditSpecAction;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    ({ adminEditSpecAction } = await import("../actions"));
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    const stamp = `${owner}-${Date.now()}`;
    brandId = (await m.sql<{ id: number }>(
      `INSERT INTO brands (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
      owner, `Test Brand ${stamp}`, `test-brand-${stamp}`,
    ))[0]!.id;
    ingredientId = (await m.sql<{ id: number }>(
      `INSERT INTO ingredients (owner_id, kind, name) VALUES ($1, 'botanical', $2) RETURNING id`,
      owner, `Test Botanical ${stamp}`,
    ))[0]!.id;
    juniperId = (await m.sql<{ id: number }>(
      `SELECT id FROM ingredients WHERE owner_id = $1 AND kind = 'botanical' AND name = 'Juniper'`, owner,
    ))[0]?.id;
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

  it("returns the owner's brand", async () => {
    currentUser = { id: owner, role: "user" };
    expect(await adminEditSpecAction("brands", brandId)).toMatchObject({ ok: true, row: { id: brandId } });
  });

  it("does not expose the brand to a stranger", async () => {
    currentUser = { id: stranger, role: "user" };
    expect(await adminEditSpecAction("brands", brandId)).toEqual({ ok: false, error: "That item could not be found." });
  });

  it("returns a custom botanical without a lock", async () => {
    currentUser = { id: owner, role: "user" };
    const spec = await adminEditSpecAction("ingredients", ingredientId);
    expect(spec).toMatchObject({ ok: true, row: { id: ingredientId } });
    if (!spec.ok) throw new Error(spec.error);
    expect(spec.row!.locked).toBeUndefined();
  });

  it("preserves the built-in Juniper lock when a preset row exists", async (context) => {
    if (juniperId === undefined) {
      context.skip();
      return;
    }
    currentUser = { id: owner, role: "user" };
    const spec = await adminEditSpecAction("ingredients", juniperId);
    expect(spec).toMatchObject({ ok: true, row: { id: juniperId, locked: { tag: "Built-in", allowDelete: true } } });
    if (!spec.ok) throw new Error(spec.error);
    expect(spec.row!.locked!.reason).toBeTruthy();
  });
});
