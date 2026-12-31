import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: session.id }) }));

/**
 * Opt-in, like the other integration tests: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database.
 * The bodies are the ones ios/Rickhouse/EditDrafts.swift builds: the three lists together, amounts as numbers or null,
 * distilleryId on mashbills, inferred on distilleries only.
 */
describe.skipIf(!url)("a label's inferred mashbill, sent the way the phone sends it, against a real database", () => {
  let m: Db | undefined;
  let fx: Fixtures;
  let owner: number;
  let route: typeof import("../route");

  const call = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
  const patch = (id: number, body: unknown) =>
    route.PATCH(new NextRequest(`https://rickhouse.example.com/api/v1/expressions/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }), call(id));
  const read = async (id: number) =>
    (await (await route.GET(new NextRequest(`https://rickhouse.example.com/api/v1/expressions/${id}`), call(id))).json()) as {
      links: { mashbills: { id: number; inferred: boolean }[] };
    };
  const mashbillRows = async (label: number) =>
    m!.sql<{ mashbill_id: number; position: number; share_pct: number | null; distillery_id: number | null; is_inferred: boolean }>(
      `SELECT mashbill_id, position, share_pct::int AS share_pct, distillery_id, is_inferred FROM expression_mashbills WHERE expression_id = $1 ORDER BY position`, label);
  const distilleryRows = async (label: number) =>
    m!.sql<{ distillery_id: number; share_pct: number | null; is_inferred: boolean }>(
      `SELECT distillery_id, share_pct::int AS share_pct, is_inferred FROM expression_distilleries WHERE expression_id = $1 ORDER BY position`, label);

  /** A label with two distilleries and two mashbills (the account's own "Low Rye" and "High Rye"), the first mashbill inferred. */
  async function seed() {
    const [cat] = await m!.sql<{ id: number }>(`SELECT id FROM categories ORDER BY id LIMIT 1`);
    const label = await fx.mkLabel(owner, cat!.id, `Inferred ${Math.random().toString(36).slice(2, 8)}`);
    const dist: number[] = [];
    for (const name of ["Alpha", "Beta"]) {
      const slug = `${name}-${Math.random().toString(36).slice(2, 8)}`;
      const [d] = await m!.sql<{ id: number }>(`INSERT INTO distilleries (name, slug, owner_id) VALUES ($1, $2, $3) RETURNING id`, slug, slug, owner);
      dist.push(d!.id);
    }
    const mash: number[] = [];
    for (const name of ["Low Rye", "High Rye"]) {
      mash.push((await m!.sql<{ id: number }>(`SELECT id FROM mashbills WHERE owner_id = $1 AND name = $2 AND is_generic`, owner, name))[0]!.id);
    }
    for (const [position, id] of dist.entries()) {
      await m!.sql(`INSERT INTO expression_distilleries (expression_id, distillery_id, position, share_pct, is_inferred) VALUES ($1, $2, $3, 50, $4)`, label, id, position, position === 1);
    }
    for (const [position, id] of mash.entries()) {
      await m!.sql(`INSERT INTO expression_mashbills (expression_id, mashbill_id, position, share_pct, distillery_id, is_inferred) VALUES ($1, $2, $3, 50, $4, $5)`, label, id, position, dist[position], position === 0);
    }
    return { label, dist: dist as [number, number], mash: mash as [number, number] };
  }

  /** The body the phone builds from the rows: no `inferred` on a mashbill, `inferred` always on a distillery. */
  const phoneBody = (dists: { id: number; amount: number | null; inferred: boolean }[], mashes: { id: number; amount: number | null; distilleryId: number | null }[]) => ({
    distilleries: dists,
    mashbills: mashes,
    finishes: [],
  });

  beforeAll(async () => {
    m = await connect();
    const [db] = await m.sql<{ current_database: string }>(`SELECT current_database()`);
    if (!db!.current_database.includes("test")) throw new Error(`Refusing to write to "${db!.current_database}": not a test database.`);
    fx = fixtures(m);
    owner = await fx.mkUser();
    session.id = owner;
    route = await import("../route");
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  it("keeps the first mashbill marked and the second unmarked through a reorder with a changed share", async () => {
    const { label, dist, mash } = await seed();
    const res = await patch(label, phoneBody(
      [{ id: dist[0], amount: 50, inferred: false }, { id: dist[1], amount: 50, inferred: true }],
      [{ id: mash[1], amount: 70, distilleryId: dist[1] }, { id: mash[0], amount: 30, distilleryId: dist[0] }],
    ));
    expect(res.status).toBe(200);
    const rows = await mashbillRows(label);
    expect(rows.map((r) => [r.mashbill_id, r.share_pct, r.is_inferred])).toEqual([[mash[1], 70, false], [mash[0], 30, true]]);
    expect(rows.map((r) => r.distillery_id)).toEqual([dist[1], dist[0]]);
  });

  it("keeps the mark when the edit changes only the distilleries", async () => {
    const { label, dist, mash } = await seed();
    const res = await patch(label, phoneBody(
      [{ id: dist[0], amount: 80, inferred: false }, { id: dist[1], amount: 20, inferred: false }],
      [{ id: mash[0], amount: 50, distilleryId: dist[0] }, { id: mash[1], amount: 50, distilleryId: dist[1] }],
    ));
    expect(res.status).toBe(200);
    expect((await mashbillRows(label)).map((r) => [r.mashbill_id, r.is_inferred])).toEqual([[mash[0], true], [mash[1], false]]);
    expect((await distilleryRows(label)).map((r) => [r.distillery_id, r.share_pct, r.is_inferred])).toEqual([[dist[0], 80, false], [dist[1], 20, false]]);
  });

  it("clears the mark on an explicit inferred false, and GET then reports each mashbill's mark", async () => {
    const { label, dist, mash } = await seed();
    expect((await read(label)).links.mashbills.map((x) => [x.id, x.inferred])).toEqual([[mash[0], true], [mash[1], false]]);
    // An explicit false on the first, an explicit true on the second.
    const res2 = await patch(label, {
      distilleries: [{ id: dist[0], amount: 50, inferred: false }, { id: dist[1], amount: 50, inferred: true }],
      mashbills: [{ id: mash[0], amount: 50, distilleryId: dist[0], inferred: false }, { id: mash[1], amount: 50, distilleryId: dist[1], inferred: true }],
      finishes: [],
    });
    expect(res2.status).toBe(200);
    expect((await mashbillRows(label)).map((r) => [r.mashbill_id, r.is_inferred])).toEqual([[mash[0], false], [mash[1], true]]);
    expect((await distilleryRows(label)).map((r) => r.is_inferred)).toEqual([false, true]);
    expect((await read(label)).links.mashbills.map((x) => [x.id, x.inferred])).toEqual([[mash[0], false], [mash[1], true]]);
  });
});
