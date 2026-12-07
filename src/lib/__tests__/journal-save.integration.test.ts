import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";
import type { JournalSave } from "@/lib/journal/save";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }) }));

/** Opt-in: TOURNAMENT_TEST_DATABASE_URL must name a throwaway migrated database. */
describe.skipIf(!url)("savePourAction, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let label: number;
  let category: number;
  let savePourAction: typeof import("@/app/(app)/journal/actions").savePourAction;
  let bottleState: typeof import("@/lib/bottles/state");

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    const cat = await fx.mkCategories();
    category = cat.whiskey;
    owner = await fx.mkUser();
    session.id = owner;
    label = await fx.mkLabel(owner, cat.whiskey, "Journal Save Reserve");
    bottleState = await import("@/lib/bottles/state");
    ({ savePourAction } = await import("@/app/(app)/journal/actions"));
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  function pour(bottleId: number | null, changes: Partial<JournalSave> = {}): JournalSave {
    return {
      editId: null, labelId: label, bottleId, source: "owned", tastedAt: "", tastedOn: "2026-12-01",
      rating: null, tags: [], nose: "", palate: "", finish: "", overall: "", bottle: null,
      ...changes,
    };
  }

  async function bottleRow(id: number) {
    return (await m.sql<{ fill_pct: number; is_open: boolean; date_opened: string | null }>(
      `SELECT fill_pct, is_open, date_opened::text FROM bottles WHERE id = $1`, id,
    ))[0]!;
  }

  async function tastingRows(bottleId: number) {
    return m.sql<{ id: number; expression_id: number; bottle_id: number; rating: string | null; overall: string | null }>(
      `SELECT id, expression_id, bottle_id, rating, overall FROM tasting_notes WHERE owner_id = $1 AND bottle_id = $2`,
      owner, bottleId,
    );
  }

  async function openBottle() {
    const id = await fx.mkBottle(owner, label);
    await m.sql(`UPDATE bottles SET is_open = true, status = 'open', fill_pct = 60, date_opened = '2026-11-01' WHERE id = $1`, id);
    return id;
  }

  it("saves a tasting and opens a sealed bottle at half full", async () => {
    const bottle = await fx.mkBottle(owner, label);
    const result = await savePourAction(pour(bottle, { bottle: { fillPct: 50 } }));
    expect(result).toMatchObject({ ok: true, note: "Saved. Fill level: ½ full" });
    expect(await tastingRows(bottle)).toEqual([
      expect.objectContaining({ id: result.ok ? result.id : -1, expression_id: label, bottle_id: bottle, rating: null, overall: null }),
    ]);
    expect(await bottleRow(bottle)).toMatchObject({ fill_pct: 50, is_open: true });
  });

  it("marks an open bottle sealed, clears its date and restores full fill", async () => {
    const bottle = await openBottle();
    expect(await savePourAction(pour(bottle, { bottle: { markSealed: true, fillPct: 50 } })))
      .toMatchObject({ ok: true, note: "Saved. Marked sealed." });
    expect(await bottleRow(bottle)).toEqual({ fill_pct: 100, is_open: false, date_opened: null });
  });

  it("clears the opened date while keeping the bottle open and its fill unchanged", async () => {
    const bottle = await openBottle();
    expect(await savePourAction(pour(bottle, { bottle: { dateOpened: null } })))
      .toMatchObject({ ok: true, note: "Saved. Opened: date unknown" });
    expect(await bottleRow(bottle)).toEqual({ fill_pct: 60, is_open: true, date_opened: null });
  });

  it("sets the opened date without changing the fill", async () => {
    const bottle = await openBottle();
    expect(await savePourAction(pour(bottle, { bottle: { dateOpened: "2026-11-02" } })))
      .toMatchObject({ ok: true, note: "Saved. Opened: 2026-11-02" });
    expect(await bottleRow(bottle)).toEqual({ fill_pct: 60, is_open: true, date_opened: "2026-11-02" });
  });

  it("saves an elsewhere tasting as bar and ignores bottle changes without a bottle id", async () => {
    const result = await savePourAction(pour(null, { source: "bar", tastedAt: "Library bar", bottle: { fillPct: 50 } }));
    expect(result).toMatchObject({ ok: true, note: "Saved." });
    if (!result.ok) throw new Error(result.error);
    expect(await m.sql(`SELECT source, bottle_id, tasted_at FROM tasting_notes WHERE id = $1 AND owner_id = $2`, result.id, owner))
      .toEqual([{ source: "bar", bottle_id: null, tasted_at: "Library bar" }]);
  });

  it("reports a missing bottle after saving the tasting without losing the row", async () => {
    const bottle = await fx.mkBottle(owner, label);
    const spy = vi.spyOn(bottleState, "updateBottle").mockResolvedValueOnce(null);
    try {
      expect(await savePourAction(pour(bottle, { bottle: { fillPct: 50 } }))).toEqual({
        ok: false, part: "bottle", tastingSaved: true, savedId: (await tastingRows(bottle))[0]!.id,
        error: "Your pour was saved, but the bottle could not be updated: that bottle is gone.",
      });
      expect(await tastingRows(bottle)).toHaveLength(1);
      expect(await bottleRow(bottle)).toMatchObject({ fill_pct: 100, is_open: false });
    } finally {
      spy.mockRestore();
    }
  });

  it("refuses a malformed opened date before saving anything", async () => {
    const bottle = await openBottle();
    const result = await savePourAction(pour(bottle, { bottle: { dateOpened: "not a date" } }));
    expect(result).toEqual({ ok: false, part: "tasting", tastingSaved: false, error: "Check the fields." });
    expect(await tastingRows(bottle)).toHaveLength(0);
    expect(await bottleRow(bottle)).toEqual({ fill_pct: 60, is_open: true, date_opened: "2026-11-01" });
  });

  it("reports a thrown bottle update error generically (no database text) while retaining the tasting", async () => {
    const bottle = await fx.mkBottle(owner, label);
    const spy = vi.spyOn(bottleState, "updateBottle").mockRejectedValueOnce(new Error('relation "bottles" violates constraint secret_internal'));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const rows = () => tastingRows(bottle);
      const result = await savePourAction(pour(bottle, { bottle: { fillPct: 50 } }));
      expect(result).toEqual({
        ok: false, part: "bottle", tastingSaved: true, savedId: (await rows())[0]!.id,
        error: "Your pour was saved, but the bottle could not be updated: that bottle could not be updated.",
      });
      expect(JSON.stringify(result)).not.toContain("secret_internal");
      expect(await rows()).toHaveLength(1);
    } finally {
      spy.mockRestore();
      log.mockRestore();
    }
  });

  it("marks an emptied bottle finished with the same save", async () => {
    const bottle = await openBottle();
    expect(await savePourAction(pour(bottle, { bottle: { fillPct: 0, markFinished: true } })))
      .toMatchObject({ ok: true, note: "Saved. Fill level: Empty. Marked finished." });
    expect(await bottleRow(bottle)).toMatchObject({ fill_pct: 0, is_open: true });
    expect((await m.sql<{ status: string }>(`SELECT status FROM bottles WHERE id = $1`, bottle))[0]!.status).toBe("killed");
  });

  it("rejects rating 11 before saving a tasting or changing the bottle", async () => {
    const bottle = await fx.mkBottle(owner, label);
    expect(await savePourAction(pour(bottle, { rating: 11, bottle: { fillPct: 50 } }))).toEqual({
      ok: false, part: "tasting", tastingSaved: false, error: "10 at the highest.",
    });
    expect(await tastingRows(bottle)).toHaveLength(0);
    expect(await bottleRow(bottle)).toMatchObject({ fill_pct: 100, is_open: false });
  });

  it("rejects another owner's bottle before saving the tasting", async () => {
    const stranger = await fx.mkUser();
    const foreignLabel = await fx.mkLabel(stranger, category, "Foreign Journal Reserve");
    const foreign = await fx.mkBottle(stranger, foreignLabel);
    expect(await savePourAction(pour(foreign, { bottle: { fillPct: 50 } })))
      .toMatchObject({ ok: false, part: "tasting", tastingSaved: false });
    expect(await tastingRows(foreign)).toHaveLength(0);
    expect(await bottleRow(foreign)).toMatchObject({ fill_pct: 100, is_open: false });
  });

  it("an edit that moves the tasting to another bottle of the label patches only the new bottle", async () => {
    const own = await openBottle();
    const other = await openBottle();
    const first = await savePourAction(pour(own));
    if (!first.ok) throw new Error(first.error);
    expect(await savePourAction(pour(other, { editId: first.id, bottle: { fillPct: 20 } }))).toMatchObject({ ok: true });
    expect(await tastingRows(other)).toEqual([expect.objectContaining({ id: first.id })]);
    expect(await tastingRows(own)).toHaveLength(0);
    expect(await bottleRow(other)).toMatchObject({ fill_pct: 20 });
    expect(await bottleRow(own)).toMatchObject({ fill_pct: 60, is_open: true, date_opened: "2026-11-01" });
  });

  it("an edit naming another owner's bottle fails before any bottle is touched", async () => {
    const own = await openBottle();
    const stranger = await fx.mkUser();
    const foreign = await fx.mkBottle(stranger, await fx.mkLabel(stranger, category, "Foreign Edit Reserve"));
    const first = await savePourAction(pour(own));
    if (!first.ok) throw new Error(first.error);
    expect(await savePourAction(pour(foreign, { editId: first.id, bottle: { fillPct: 20 } }))).toMatchObject({ ok: false, part: "tasting", tastingSaved: false });
    expect(await tastingRows(own)).toHaveLength(1);
    expect(await bottleRow(foreign)).toMatchObject({ fill_pct: 100, is_open: false });
    expect(await bottleRow(own)).toMatchObject({ fill_pct: 60 });
  });

  it("an edit whose bottleId is not a positive whole number is refused and the bottle stays", async () => {
    const own = await openBottle();
    const first = await savePourAction(pour(own));
    if (!first.ok) throw new Error(first.error);
    for (const bad of ["5", String(own), 1.5, 0, -3, Number.NaN, true, {}]) {
      expect(await savePourAction(pour(bad as unknown as number, { editId: first.id, bottle: { fillPct: 20 } })), String(bad)).toMatchObject({ ok: false, part: "tasting", tastingSaved: false });
    }
    expect(await m.sql(`SELECT bottle_id FROM tasting_notes WHERE id = $1`, first.id)).toEqual([{ bottle_id: own }]);
    expect(await bottleRow(own)).toMatchObject({ fill_pct: 60 });
  });

  it("an edit to Elsewhere removes the bottle and never touches a bottle", async () => {
    const own = await openBottle();
    const first = await savePourAction(pour(own));
    if (!first.ok) throw new Error(first.error);
    expect(await savePourAction(pour(null, { editId: first.id, source: "sample", tastedAt: "Dave's", bottle: { fillPct: 20, markFinished: true } }))).toMatchObject({ ok: true, note: "Saved." });
    expect(await m.sql(`SELECT bottle_id, source, tasted_at FROM tasting_notes WHERE id = $1`, first.id)).toEqual([{ bottle_id: null, source: "sample", tasted_at: "Dave's" }]);
    expect(await bottleRow(own)).toMatchObject({ fill_pct: 60, is_open: true });
  });

  it("an edit of an elsewhere tasting that gains a bottle patches that bottle", async () => {
    const other = await openBottle();
    const first = await savePourAction(pour(null, { source: "bar" }));
    if (!first.ok) throw new Error(first.error);
    expect(await savePourAction(pour(other, { editId: first.id, bottle: { fillPct: 20 } }))).toMatchObject({ ok: true });
    expect(await bottleRow(other)).toMatchObject({ fill_pct: 20 });
  });

  it("refuses a malformed editId or labelId with a tasting failure and no throw", async () => {
    const bottle = await fx.mkBottle(owner, label);
    const fail = { ok: false, part: "tasting", tastingSaved: false, error: "Check the fields." };
    for (const editId of [1.5, "x", 0, -1, 2 ** 40]) expect(await savePourAction(pour(bottle, { editId: editId as unknown as number })), String(editId)).toEqual(fail);
    for (const labelId of [0, "5", -2, 1.5, Number.NaN]) expect(await savePourAction(pour(bottle, { labelId: labelId as unknown as number })), String(labelId)).toEqual(fail);
    expect(await savePourAction(pour(bottle, { bottle: { dateOpened: "2026-13" } }))).toEqual(fail);
    expect(await tastingRows(bottle)).toHaveLength(0);
  });

  it("deletes the signed-in owner's tasting; another owner's and a missing id are gone", async () => {
    const { deleteTastingAction } = await import("@/app/(app)/journal/actions");
    const bottle = await fx.mkBottle(owner, label);
    const mine = await savePourAction(pour(bottle));
    if (!mine.ok) throw new Error(mine.error);
    const stranger = await fx.mkUser();
    const theirLabel = await fx.mkLabel(stranger, category, "Foreign Delete Reserve");
    const [theirs] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, tasted_on) VALUES ($1, $2, '2026-12-01') RETURNING id`, stranger, theirLabel);
    const gone = { ok: false, error: "That tasting is gone." };
    expect(await deleteTastingAction(theirs!.id)).toEqual(gone);
    expect(await deleteTastingAction(2_000_000_000)).toEqual(gone);
    expect(await deleteTastingAction(-1)).toEqual(gone);
    expect(await deleteTastingAction(1.5)).toEqual(gone);
    expect(await m.sql(`SELECT id FROM tasting_notes WHERE id = $1`, theirs!.id)).toHaveLength(1);
    expect(await deleteTastingAction(mine.id)).toEqual({ ok: true });
    expect(await m.sql(`SELECT id FROM tasting_notes WHERE id = $1`, mine.id)).toHaveLength(0);
    expect(await deleteTastingAction(mine.id)).toEqual(gone);
  });

  it("edits the tasting in place and retains its original label, with a bottle change only through bottleId", async () => {
    const bottle = await fx.mkBottle(owner, label);
    const result = await savePourAction(pour(bottle, { rating: 7, overall: "First pour" }));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    // The client's labelId cannot move the row to another label; the bottle stays because the edit names it.
    expect(await savePourAction(pour(bottle, { editId: result.id, labelId: label + 1_000_000, rating: 8.5, overall: "Second impression" })))
      .toEqual({ ok: true, id: result.id, note: "Saved." });
    expect(await tastingRows(bottle)).toEqual([
      { id: result.id, expression_id: label, bottle_id: bottle, rating: "8.5", overall: "Second impression" },
    ]);
    expect(await m.sql(`SELECT id, source FROM tasting_notes WHERE owner_id = $1 AND expression_id = $2`, owner, label))
      .toContainEqual({ id: result.id, source: "owned" });
    expect(await m.sql(`SELECT id FROM tasting_notes WHERE owner_id = $1 AND overall = $2`, owner, "Second impression"))
      .toEqual([{ id: result.id }]);
  });
});
