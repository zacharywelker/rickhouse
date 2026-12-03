import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  brands,
  categories,
  distilleries,
  expressionDistilleries,
  expressionFinishMashbills,
  expressionFinishes,
  expressionMashbills,
  expressions,
  finishes,
  housekeepingDismissals,
  mashbillGrains,
  mashbills,
  users,
} from "@/db/schema";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }) }));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("accepting a suggestion saves the label's three lists together, against a real database", () => {
  let db: typeof import("@/db").db;
  let actions: typeof import("@/app/(app)/housekeeping/missing-link-actions");
  let forms: typeof import("@/lib/expressions/form-data");
  let owner: number;
  let bourbon: number;
  let n = 0;
  const mine = { brands: [] as number[], labels: [] as number[], distilleries: [] as number[], mashbills: [] as number[], finishes: [] as number[] };
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const label = async (brandId: number) => {
    const name = `Ml7 Label ${++n}`;
    const [row] = await db
      .insert(expressions)
      .values({ ownerId: owner, brandId, categoryId: bourbon, name, slug: slug(`${name}-${brandId}`), msrp: "40", proof: "90", ageYears: "4" })
      .returning();
    mine.labels.push(row!.id);
    return row!;
  };
  const recipe = async (corn: number, rye: number, malt: number) => {
    const [row] = await db.insert(mashbills).values({ ownerId: owner }).returning();
    mine.mashbills.push(row!.id);
    await db.insert(mashbillGrains).values([
      { mashbillId: row!.id, grain: "Corn", percent: String(corn), position: 0 },
      { mashbillId: row!.id, grain: "Rye", percent: String(rye), position: 1 },
      { mashbillId: row!.id, grain: "Malted Barley", percent: String(malt), position: 2 },
    ]);
    return row!;
  };
  const finish = async () => {
    const name = `Ml7 Finish ${++n}`;
    const [row] = await db.insert(finishes).values({ ownerId: owner, name, slug: slug(name) }).returning();
    mine.finishes.push(row!.id);
    return row!;
  };

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_housekeeping_test") {
      throw new Error("Housekeeping integration tests require rickhouse_housekeeping_test");
    }
    process.env.SESSION_SECRET ??= "x".repeat(40);
    ({ db } = await import("@/db"));
    actions = await import("@/app/(app)/housekeeping/missing-link-actions");
    forms = await import("@/lib/expressions/form-data");
    const accounts = await db.select().from(users).where(inArray(users.username, ["admin"]));
    owner = accounts[0]!.id;
    session.id = owner;
    const [category] = await db.select().from(categories).where(eq(categories.slug, "bourbon"));
    bourbon = category!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(housekeepingDismissals).where(eq(housekeepingDismissals.ownerId, owner));
    if (mine.labels.length) await db.delete(expressions).where(inArray(expressions.id, mine.labels));
    if (mine.distilleries.length) await db.delete(distilleries).where(inArray(distilleries.id, mine.distilleries));
    if (mine.mashbills.length) await db.delete(mashbills).where(inArray(mashbills.id, mine.mashbills));
    if (mine.finishes.length) await db.delete(finishes).where(inArray(finishes.id, mine.finishes));
    if (mine.brands.length) await db.delete(brands).where(inArray(brands.id, mine.brands));
  });

  /** A brand whose `siblings` bourbons all have this distillery and this mashbill. */
  const brandWithSiblings = async (distilleryId: number, mashbillId: number, siblings = 3) => {
    const name = `Ml7 Brand ${++n}`;
    const [home] = await db.insert(brands).values({ ownerId: owner, name, slug: slug(`${name}-${owner}`) }).returning();
    mine.brands.push(home!.id);
    for (let i = 0; i < siblings; i += 1) {
      const sibling = await label(home!.id);
      await db.insert(expressionDistilleries).values({ expressionId: sibling.id, distilleryId, position: 0 });
      await db.insert(expressionMashbills).values({ expressionId: sibling.id, mashbillId, position: 0 });
    }
    return home!;
  };

  it("linking the suggested distillery keeps the label's mashbill, its finishes, their pairs and an unfinished row exactly as they were", async () => {
    const [dist] = await db.insert(distilleries).values({ ownerId: owner, name: `Ml7 Dist ${++n}`, slug: `ml7-dist-${n}`, city: "Frankfort" }).returning();
    mine.distilleries.push(dist!.id);
    const sharedMash = await recipe(75, 13, 12);
    const home = await brandWithSiblings(dist!.id, sharedMash.id);

    const target = await label(home.id);
    const own = await recipe(70, 20, 10);
    const [port, sherry] = [await finish(), await finish()];
    await db.insert(expressionMashbills).values({ expressionId: target.id, mashbillId: own.id, position: 0 });
    await db.insert(expressionFinishes).values([
      { expressionId: target.id, finishId: port.id, position: 0 },
      { expressionId: target.id, finishId: sherry.id, position: 1 },
    ]);
    // Pairs: the port went on this mashbill, and one pair has no finish (the mashbill left unfinished).
    await db.insert(expressionFinishMashbills).values([
      { expressionId: target.id, mashbillId: own.id, finishId: port.id, sharePct: "60", position: 0 },
      { expressionId: target.id, mashbillId: own.id, finishId: null, sharePct: "40", position: 1 },
    ]);

    const before = await forms.loadLinks(target.id);
    expect(before.distilleries).toEqual([]);
    expect(before.finishes.length).toBeGreaterThan(0);
    const pairsBefore = await db.select().from(expressionFinishMashbills).where(eq(expressionFinishMashbills.expressionId, target.id));

    const result = await actions.acceptSuggestionAction({ field: "distillery", id: target.id, name: "Target" });
    expect(result).toMatchObject({ ok: true });

    const after = await forms.loadLinks(target.id);
    expect(after.distilleries).toEqual([expect.objectContaining({ id: dist!.id, inferred: true })]);
    // Same mashbill; the save's own rule then names the label's single distillery as its maker and gives a lone mashbill its whole share.
    expect(after.mashbills.map((row) => ({ id: row.id, label: row.label }))).toEqual(before.mashbills.map((row) => ({ id: row.id, label: row.label })));
    expect(after.mashbills[0]).toMatchObject({ distilleryId: dist!.id, amount: "100" });
    // A finish's own share is the total of its pairs, which the save derives (my seed left it blank); everything else, pairs included, is as it was.
    const withoutTotal = (rows: typeof before.finishes) => rows.map(({ share: _share, ...rest }) => rest);
    expect(withoutTotal(after.finishes)).toEqual(withoutTotal(before.finishes));
    const pairsAfter = await db.select().from(expressionFinishMashbills).where(eq(expressionFinishMashbills.expressionId, target.id));
    const key = (rows: typeof pairsBefore) => rows.map((row) => [row.mashbillId, row.finishId, row.sharePct, row.position]).sort();
    expect(key(pairsAfter)).toEqual(key(pairsBefore));
  });

  it("linking the suggested mashbill keeps the label's distilleries and finishes", async () => {
    const [dist] = await db.insert(distilleries).values({ ownerId: owner, name: `Ml7 Dist ${++n}`, slug: `ml7-dist-${n}`, city: "Frankfort" }).returning();
    mine.distilleries.push(dist!.id);
    const sharedMash = await recipe(75, 13, 12);
    const home = await brandWithSiblings(dist!.id, sharedMash.id);

    const target = await label(home.id);
    await db.insert(expressionDistilleries).values({ expressionId: target.id, distilleryId: dist!.id, position: 0, isInferred: false });
    const cask = await finish();
    await db.insert(expressionFinishes).values({ expressionId: target.id, finishId: cask.id, position: 0 });

    const before = await forms.loadLinks(target.id);
    expect(before.mashbills).toEqual([]);

    const result = await actions.acceptSuggestionAction({ field: "mashbill", id: target.id, name: "Target" });
    expect(result).toMatchObject({ ok: true });

    const after = await forms.loadLinks(target.id);
    expect(after.mashbills).toEqual([expect.objectContaining({ id: sharedMash.id })]);
    expect(after.distilleries).toEqual(before.distilleries);
    expect(after.finishes.map((row) => row.id)).toEqual(before.finishes.map((row) => row.id));
  });

  it("accepting a generic mashbill (a style with no grains) saves it on a bourbon and reads back by its style name", async () => {
    const [dist] = await db.insert(distilleries).values({ ownerId: owner, name: `Ml7 Dist ${++n}`, slug: `ml7-dist-${n}`, city: "Frankfort" }).returning();
    mine.distilleries.push(dist!.id);
    const [generic] = await db.insert(mashbills).values({ ownerId: owner, name: `High Rye ${++n}`, isGeneric: true }).returning();
    mine.mashbills.push(generic!.id);
    const home = await brandWithSiblings(dist!.id, generic!.id);
    const target = await label(home.id);
    const result = await actions.acceptSuggestionAction({ field: "mashbill", id: target.id, name: "Target" });
    expect(result).toMatchObject({ ok: true });
    const after = await forms.loadLinks(target.id);
    expect(after.mashbills).toEqual([expect.objectContaining({ id: generic!.id, label: generic!.name })]);
  });

  it("refuses to accept for a label that no longer lacks it, and changes nothing", async () => {
    const [dist] = await db.insert(distilleries).values({ ownerId: owner, name: `Ml7 Dist ${++n}`, slug: `ml7-dist-${n}`, city: "Frankfort" }).returning();
    mine.distilleries.push(dist!.id);
    const home = await brandWithSiblings(dist!.id, (await recipe(75, 13, 12)).id);
    const target = await label(home.id);
    await db.insert(expressionDistilleries).values({ expressionId: target.id, distilleryId: dist!.id, position: 0 });
    const result = await actions.acceptSuggestionAction({ field: "distillery", id: target.id, name: "Target" });
    expect(result).toMatchObject({ ok: false });
    expect((result as { error: string }).error).toMatch(/filled in since/);
    expect((await forms.loadLinks(target.id)).distilleries).toEqual([expect.objectContaining({ id: dist!.id, inferred: false })]);
  });
});
