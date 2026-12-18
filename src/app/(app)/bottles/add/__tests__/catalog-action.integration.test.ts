import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }), getCurrentUser: async () => ({ id: session.id }) }));

const NO_LINKS = { distilleryLinks: "[]", mashbillLinks: "[]", finishLinks: "[]", ingredientLinks: "[]" };
const today = () => new Date().toISOString().slice(0, 10);

/** Opt-in, like the tournament integration tests: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("catalogBottleAction against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let stranger: number;
  let catalog: typeof import("@/app/(app)/bottles/add/actions");

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    session.id = owner;
    catalog = await import("@/app/(app)/bottles/add/actions");
  });

  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
  });

  const bottleValues = (extra: Record<string, unknown> = {}) => ({ acquisition: "purchase", status: "owned", ...extra }) as never;
  const brandOf = async (label: number) => (await m.sql<{ brand_id: number }>(`SELECT brand_id FROM expressions WHERE id = $1`, label))[0]!.brand_id;
  const labelName = async (label: number) => (await m.sql<{ name: string }>(`SELECT name FROM expressions WHERE id = $1`, label))[0]!.name;
  const bottleRow = async (id: number) =>
    (await m.sql<{ expression_id: number; notes: string | null; is_open: boolean; fill_pct: number; status: string; date_opened: string | null; release_id: number | null; expression_name_id: number | null }>(
      `SELECT expression_id, notes, is_open, fill_pct, status, date_opened::text, release_id, expression_name_id FROM bottles WHERE id = $1`, id,
    ))[0]!;
  const count = async (table: string, col: string, id: number) => (await m.sql<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE ${col} = $1`, id))[0]!.n;

  /** The input of an edit: the label by id, no label write, the bottle's own values. */
  const edit = (bottleId: number, expressionId: number, bottle: Record<string, unknown>) =>
    catalog.catalogBottleAction({ bottleId, expressionId, label: null, links: null, ttbIds: "", bottle: bottleValues(bottle) });

  it("saves only the label when bottle is null", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Only Label");
    const before = await count("bottles", "expression_id", label);
    const out = await catalog.catalogBottleAction({
      expressionId: label,
      label: { brandId: String(await brandOf(label)), categoryId: String(cat.whiskey), name: "Only Label Renamed" },
      links: NO_LINKS,
      ttbIds: "",
      bottle: null,
    });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true, bottleId: null, expressionId: label });
    expect(await labelName(label)).toBe("Only Label Renamed");
    expect(await count("bottles", "expression_id", label)).toBe(before);
  });

  it("writes other names and vintages of an existing label", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Names Label");
    const out = await catalog.catalogBottleAction({
      expressionId: label,
      label: null,
      links: null,
      ttbIds: "",
      otherNames: "Old Name (1980–1990)\nPlain Old",
      releases: JSON.stringify([{ id: "", name: "Vintage One", year: "2020" }]),
      bottle: null,
    });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true, bottleId: null });
    const names = await m.sql<{ name: string; year_from: number | null }>(`SELECT name, year_from FROM expression_names WHERE expression_id = $1 ORDER BY name`, label);
    expect(names.map((n) => n.name)).toEqual(["Old Name", "Plain Old"]);
    const releases = await m.sql<{ name: string; release_year: number | null }>(`SELECT name, release_year FROM expression_releases WHERE expression_id = $1`, label);
    expect(releases).toEqual([{ name: "Vintage One", release_year: 2020 }]);
    const bad = await catalog.catalogBottleAction({ expressionId: label, label: null, links: null, ttbIds: "", releases: "not json", bottle: null });
    expect(bad).toMatchObject({ ok: false, labelErrors: { releases: expect.any(String) } });
  });

  it("updates the bottle and leaves the label's other bottles alone", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Siblings");
    const a = await fx.mkBottle(owner, label);
    const b = await fx.mkBottle(owner, label);
    const out = await edit(a, label, { notes: "edited" });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true, bottleId: a, expressionId: label });
    expect((await bottleRow(a)).notes).toBe("edited");
    expect((await bottleRow(b)).notes).toBeNull();
    expect(await count("bottles", "expression_id", label)).toBe(2);
  });

  it("moves tastings and tournament entries when the label changes", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "Move From");
    const to = await fx.mkLabel(owner, cat.whiskey, "Move To");
    const bottle = await fx.mkBottle(owner, from);
    const [tasting] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id) VALUES ($1, $2, $3) RETURNING id`, owner, from, bottle);
    const [t] = await m.sql<{ id: number }>(`INSERT INTO tournaments (owner_id, name, heat_size) VALUES ($1, 'T', 4) RETURNING id`, owner);
    const [entry] = await m.sql<{ id: number }>(
      `INSERT INTO tournament_entries (tournament_id, owner_id, bottle_id, expression_id, display_name) VALUES ($1, $2, $3, $4, 'b') RETURNING id`, t!.id, owner, bottle, from,
    );
    // A layout row that points at the old label's gallery photo goes stale with the move.
    const [oldPhoto] = await m.sql<{ id: number }>(`INSERT INTO expression_photos (expression_id, file_path, thumb_path) VALUES ($1, 'p.jpg', 't.jpg') RETURNING id`, from);
    await m.sql(`INSERT INTO bottle_photo_layout (bottle_id, label_photo_id, position) VALUES ($1, $2, 0)`, bottle, oldPhoto!.id);

    const out = await edit(bottle, to, {});
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true, bottleId: bottle, expressionId: to });
    expect((await bottleRow(bottle)).expression_id).toBe(to);
    expect((await m.sql<{ expression_id: number }>(`SELECT expression_id FROM tasting_notes WHERE id = $1`, tasting!.id))[0]!.expression_id).toBe(to);
    expect((await m.sql<{ expression_id: number }>(`SELECT expression_id FROM tournament_entries WHERE id = $1`, entry!.id))[0]!.expression_id).toBe(to);
    expect(await count("bottle_photo_layout", "bottle_id", bottle)).toBe(0);
  });

  it("resets a vintage or label version that belongs to the old label", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "Reset From");
    const to = await fx.mkLabel(owner, cat.whiskey, "Reset To");
    const [release] = await m.sql<{ id: number }>(`INSERT INTO expression_releases (expression_id, name) VALUES ($1, 'Old Vintage') RETURNING id`, from);
    const [name] = await m.sql<{ id: number }>(`INSERT INTO expression_names (expression_id, name) VALUES ($1, 'Old Version') RETURNING id`, from);
    const bottle = await fx.mkBottle(owner, from);
    await m.sql(`UPDATE bottles SET release_id = $1, expression_name_id = $2 WHERE id = $3`, release!.id, name!.id, bottle);

    const out = await edit(bottle, to, { releaseId: String(release!.id), expressionNameId: String(name!.id) });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true });
    expect(await bottleRow(bottle)).toMatchObject({ expression_id: to, release_id: null, expression_name_id: null });
  });

  it("a label that fails validation saves nothing, bottle included", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Invalid Label");
    const bottle = await fx.mkBottle(owner, label);
    const out = await catalog.catalogBottleAction({
      bottleId: bottle,
      expressionId: label,
      label: { brandId: String(await brandOf(label)), categoryId: String(cat.whiskey), name: "" },
      links: NO_LINKS,
      ttbIds: "",
      bottle: bottleValues({ notes: "should not land" }),
    });
    expect(out).toMatchObject({ ok: false, labelErrors: { name: expect.any(String) } });
    expect(await labelName(label)).toBe("Invalid Label");
    expect((await bottleRow(bottle)).notes).toBeNull();
  });

  it("refuses a bottle id that is not the owner's", async () => {
    const theirLabel = await fx.mkLabel(stranger, cat.whiskey, "Theirs");
    const theirs = await fx.mkBottle(stranger, theirLabel);
    const mine = await fx.mkLabel(owner, cat.whiskey, "Mine");
    expect(await edit(theirs, mine, { notes: "stolen" })).toMatchObject({ ok: false, error: "That bottle is gone." });
    const row = await bottleRow(theirs);
    expect(row).toMatchObject({ expression_id: theirLabel, notes: null });
    // Editing needs a label.
    const own = await fx.mkBottle(owner, mine);
    expect(await catalog.catalogBottleAction({ bottleId: own, expressionId: null, label: null, links: null, ttbIds: "", bottle: bottleValues() })).toMatchObject({ ok: false, error: "Choose a label." });
  });

  it("an opened bottle gets today's date once and keeps it", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Open Once");
    const bottle = await fx.mkBottle(owner, label);
    expect(await edit(bottle, label, { isOpen: true, fillPct: "100", dateOpened: "" })).toMatchObject({ ok: true });
    expect(await bottleRow(bottle)).toMatchObject({ is_open: true, status: "open", date_opened: today() });
    await m.sql(`UPDATE bottles SET date_opened = '2026-01-02' WHERE id = $1`, bottle);
    expect(await edit(bottle, label, { isOpen: true, fillPct: "60", dateOpened: "", status: "open" })).toMatchObject({ ok: true });
    expect(await bottleRow(bottle)).toMatchObject({ is_open: true, fill_pct: 60, status: "open", date_opened: "2026-01-02" });
  });

  it("an edit keeps a stored bottle count the sheet does not post", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Keep Retired");
    const bottle = await fx.mkBottle(owner, label);
    await m.sql(`UPDATE bottles SET bottle_count = 321, age_statement = 'Stored' WHERE id = $1`, bottle);
    expect(await edit(bottle, label, { notes: "x", ageStatement: "Stored" })).toMatchObject({ ok: true });
    expect((await m.sql<{ bottle_count: number | null }>(`SELECT bottle_count FROM bottles WHERE id = $1`, bottle))[0]!.bottle_count).toBe(321);
  });

  it("a move to another account's label is refused and changes nothing", async () => {
    const from = await fx.mkLabel(owner, cat.whiskey, "Steal From");
    const theirs = await fx.mkLabel(stranger, cat.whiskey, "Steal To");
    const bottle = await fx.mkBottle(owner, from);
    const [tasting] = await m.sql<{ id: number }>(`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id) VALUES ($1, $2, $3) RETURNING id`, owner, from, bottle);
    expect(await edit(bottle, theirs, { notes: "moved" })).toMatchObject({ ok: false, error: "That label is gone. Search for it again." });
    expect(await bottleRow(bottle)).toMatchObject({ expression_id: from, notes: null });
    expect((await m.sql<{ expression_id: number }>(`SELECT expression_id FROM tasting_notes WHERE id = $1`, tasting!.id))[0]!.expression_id).toBe(from);
  });

  it("is atomic: a bottle write that fails in the database undoes the label write", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Atomic Label");
    const bottle = await fx.mkBottle(owner, label);
    const out = await catalog.catalogBottleAction({
      bottleId: bottle,
      expressionId: label,
      label: { brandId: String(await brandOf(label)), categoryId: String(cat.whiskey), name: "Atomic Renamed" },
      links: NO_LINKS,
      ttbIds: "",
      otherNames: "Atomic Old Name",
      // Passes validation; the store does not exist, so the bottle's update fails after the label was written.
      bottle: bottleValues({ storeId: "2000000000", notes: "nope" }),
    });
    expect(out).toMatchObject({ ok: false });
    expect(await labelName(label)).toBe("Atomic Label");
    expect(await count("expression_names", "expression_id", label)).toBe(0);
    expect((await bottleRow(bottle)).notes).toBeNull();
  });

  it("a killed bottle keeps the open state and status as typed", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Killed Bottle");
    const bottle = await fx.mkBottle(owner, label);
    await m.sql(`UPDATE bottles SET status = 'killed', date_killed = '2026-01-01' WHERE id = $1`, bottle);
    expect(await edit(bottle, label, { status: "killed", isOpen: true, fillPct: "40", dateOpened: "" })).toMatchObject({ ok: true });
    expect(await bottleRow(bottle)).toMatchObject({ status: "killed", is_open: true, fill_pct: 40, date_opened: null });
  });

  it("a sold bottle with an Opened on date keeps it when the open box is unticked", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Sold Keeps Date");
    const bottle = await fx.mkBottle(owner, label);
    await m.sql(`UPDATE bottles SET status = 'sold', is_open = true, date_opened = '2025-05-05', fill_pct = 40 WHERE id = $1`, bottle);
    expect(await edit(bottle, label, { status: "sold", isOpen: false, fillPct: "40", dateOpened: "" })).toMatchObject({ ok: true });
    expect(await bottleRow(bottle)).toMatchObject({ status: "sold", is_open: false, date_opened: "2025-05-05" });
  });

  it("a new label's bottle never keeps another label's version or release from the payload", async () => {
    const other = await fx.mkLabel(owner, cat.whiskey, "Other Label For Version");
    const [name] = await m.sql<{ id: number }>(`INSERT INTO expression_names (expression_id, name) VALUES ($1, 'Other Old Name') RETURNING id`, other);
    const [release] = await m.sql<{ id: number }>(`INSERT INTO expression_releases (expression_id, name) VALUES ($1, 'Other Vintage') RETURNING id`, other);
    const out = await catalog.catalogBottleAction({
      expressionId: null,
      label: { brandId: String(await brandOf(other)), categoryId: String(cat.whiskey), name: "Fresh Label No Version" },
      links: NO_LINKS,
      ttbIds: "",
      bottle: bottleValues({ expressionNameId: String(name!.id), releaseId: String(release!.id) }),
    });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true });
    const bottleId = (out as { bottleId: number }).bottleId;
    expect(await bottleRow(bottleId)).toMatchObject({ expression_name_id: null, release_id: null });
  });

  it.each(["vodka", "amaro", "liqueur", "cream-liqueur"])("adds and edits a bottle on an existing %s label (the spirit rules leave out its release)", async (slug) => {
    const [category] = await m.sql<{ id: number }>(`SELECT id FROM categories WHERE slug = $1 LIMIT 1`, slug);
    expect(category, `no ${slug} category in the test database`).toBeDefined();
    const label = await fx.mkLabel(owner, category!.id, `Spirit Rules ${slug}`);
    const added = await catalog.catalogBottleAction({ expressionId: label, label: null, links: null, ttbIds: "", bottle: bottleValues({ notes: "first" }) });
    expect(added, JSON.stringify(added)).toMatchObject({ ok: true });
    const bottle = (added as { bottleId: number }).bottleId;
    expect(await edit(bottle, label, { notes: "second" })).toMatchObject({ ok: true });
    expect((await bottleRow(bottle)).notes).toBe("second");
  });

  describe("Opened on against the stored killed date", () => {
    const killed = async (name: string) => {
      const label = await fx.mkLabel(owner, cat.whiskey, name);
      const bottle = await fx.mkBottle(owner, label);
      await m.sql(`UPDATE bottles SET status = 'killed', date_killed = '2026-01-10', is_open = true, date_opened = '2025-12-01', fill_pct = 0 WHERE id = $1`, bottle);
      return { label, bottle };
    };
    const typed = (opened: string) => ({ status: "killed", isOpen: true, fillPct: "0", dateOpened: opened });

    it("an Opened on after the killed date is refused on that field and nothing is written", async () => {
      const { label, bottle } = await killed("Killed Later");
      const out = await edit(bottle, label, { ...typed("2026-02-01"), notes: "must not land" });
      expect(out).toMatchObject({ ok: false, bottleErrors: { dateOpened: expect.any(String) } });
      expect(await bottleRow(bottle)).toMatchObject({ date_opened: "2025-12-01", notes: null });
    });

    it("an Opened on before the killed date saves", async () => {
      const { label, bottle } = await killed("Killed Earlier");
      expect(await edit(bottle, label, typed("2026-01-05"))).toMatchObject({ ok: true });
      expect((await bottleRow(bottle)).date_opened).toBe("2026-01-05");
    });

    describe("a bottle whose stored dates already disagree (opened after killed)", () => {
      const legacy = async (name: string) => {
        const { label, bottle } = await killed(name);
        await m.sql(`UPDATE bottles SET date_opened = '2026-03-01' WHERE id = $1`, bottle);
        return { label, bottle };
      };

      it("still saves an edit that leaves Opened on alone", async () => {
        const { label, bottle } = await legacy("Legacy Price");
        expect(await edit(bottle, label, { ...typed("2026-03-01"), pricePaid: "55" })).toMatchObject({ ok: true });
        expect(await bottleRow(bottle)).toMatchObject({ date_opened: "2026-03-01" });
      });

      it("refuses a changed Opened on that is still after the killed date, and accepts one before it", async () => {
        const { label, bottle } = await legacy("Legacy Change");
        expect(await edit(bottle, label, typed("2026-04-01"))).toMatchObject({ ok: false, bottleErrors: { dateOpened: expect.any(String) } });
        expect((await bottleRow(bottle)).date_opened).toBe("2026-03-01");
        expect(await edit(bottle, label, typed("2026-01-05"))).toMatchObject({ ok: true });
        expect((await bottleRow(bottle)).date_opened).toBe("2026-01-05");
      });
    });
  });

  it("an edit can pick a vintage by name, and a vintage removed through releases is gone", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Vintage Edit");
    const bottle = await fx.mkBottle(owner, label);
    const rows = JSON.stringify([{ id: "", name: "V1", year: "2019" }, { id: "", name: "V2", year: "2020" }]);
    const out = await catalog.catalogBottleAction({ bottleId: bottle, expressionId: label, label: null, links: null, ttbIds: "", releases: rows, vintageName: "V2", bottle: bottleValues() });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true });
    const [v2] = await m.sql<{ id: number }>(`SELECT id FROM expression_releases WHERE expression_id = $1 AND name = 'V2'`, label);
    expect((await bottleRow(bottle)).release_id).toBe(v2!.id);
    expect(await count("expression_releases", "expression_id", label)).toBe(2);
    const after = JSON.stringify([{ id: String(v2!.id), name: "V2", year: "2020" }]);
    expect(await catalog.catalogBottleAction({ expressionId: label, label: null, links: null, ttbIds: "", releases: after, bottle: null })).toMatchObject({ ok: true });
    expect((await m.sql<{ name: string }>(`SELECT name FROM expression_releases WHERE expression_id = $1`, label)).map((r) => r.name)).toEqual(["V2"]);
  });

  it("removing the vintage the bottle is on, in the same save, clears the bottle's vintage instead of failing", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Vintage Gone");
    const bottle = await fx.mkBottle(owner, label);
    const [v1] = await m.sql<{ id: number }>(`INSERT INTO expression_releases (expression_id, name) VALUES ($1, 'V1') RETURNING id`, label);
    await m.sql(`UPDATE bottles SET release_id = $1 WHERE id = $2`, v1!.id, bottle);
    const out = await catalog.catalogBottleAction({
      bottleId: bottle, expressionId: label, label: null, links: null, ttbIds: "", releases: "[]",
      bottle: bottleValues({ releaseId: String(v1!.id), notes: "kept" }),
    });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true });
    expect(await count("expression_releases", "expression_id", label)).toBe(0);
    expect(await bottleRow(bottle)).toMatchObject({ release_id: null, notes: "kept" });
  });

  it("removing the older name the bottle carries, in the same save, clears the bottle's name instead of failing", async () => {
    const label = await fx.mkLabel(owner, cat.whiskey, "Name Gone");
    const bottle = await fx.mkBottle(owner, label);
    const [n1] = await m.sql<{ id: number }>(`INSERT INTO expression_names (expression_id, name) VALUES ($1, 'Old Name') RETURNING id`, label);
    await m.sql(`UPDATE bottles SET expression_name_id = $1 WHERE id = $2`, n1!.id, bottle);
    const out = await catalog.catalogBottleAction({
      bottleId: bottle, expressionId: label, label: null, links: null, ttbIds: "", otherNames: "",
      bottle: bottleValues({ expressionNameId: String(n1!.id) }),
    });
    expect(out, JSON.stringify(out)).toMatchObject({ ok: true });
    expect(await count("expression_names", "expression_id", label)).toBe(0);
    expect((await bottleRow(bottle)).expression_name_id).toBeNull();
  });

  it("moveTargetAction returns the owner's label with its bottles, and nothing for another account's", async () => {
    const mine = await fx.mkLabel(owner, cat.whiskey, "Move Target");
    const a = await fx.mkBottle(owner, mine);
    const b = await fx.mkBottle(owner, mine);
    const target = await catalog.moveTargetAction(mine);
    expect(target?.label.id).toBe(mine);
    expect(target?.bottles.map((x) => x.id).sort()).toEqual([a, b].sort());
    const theirs = await fx.mkLabel(stranger, cat.whiskey, "Their Target");
    await fx.mkBottle(stranger, theirs);
    expect(await catalog.moveTargetAction(theirs)).toBeNull();
    expect(await catalog.moveTargetAction(Number.NaN)).toBeNull();
  });
});
