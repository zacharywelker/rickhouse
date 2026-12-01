import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { companies, distilleries, distilleryNames, finishes, housekeepingDismissals, stores, users } from "@/db/schema";

vi.mock("server-only", () => ({}));

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("missing details of reference data against a real database", () => {
  let db: typeof import("@/db").db;
  let q: typeof import("@/lib/housekeeping/missing-queries");
  let p: typeof import("@/lib/housekeeping/patch-reference");
  let dismissals: typeof import("@/lib/housekeeping/dismissals");
  let owner: number;
  let other: number;
  let n = 0;
  const mine = { distilleries: [] as number[], finishes: [] as number[], stores: [] as number[], companies: [] as number[] };
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const nm = (base: string) => `Mq ${base} ${++n}`;
  let baseline: Record<string, number>;

  const distillery = async (extra: Partial<typeof distilleries.$inferInsert> = {}, ownerId = owner) => {
    const name = nm("Dist");
    const [row] = await db.insert(distilleries).values({ ownerId, name, slug: slug(`${name}-${ownerId}`), ...extra }).returning();
    mine.distilleries.push(row!.id);
    return row!;
  };
  const finish = async (extra: Partial<typeof finishes.$inferInsert> = {}, ownerId = owner) => {
    const name = nm("Fin");
    const [row] = await db.insert(finishes).values({ ownerId, name, slug: slug(`${name}-${ownerId}`), ...extra }).returning();
    mine.finishes.push(row!.id);
    return row!;
  };
  const store = async (extra: Partial<typeof stores.$inferInsert> = {}, ownerId = owner, name = nm("Store")) => {
    const [row] = await db.insert(stores).values({ ownerId, name, slug: slug(`${name}-${ownerId}-${++n}`), ...extra }).returning();
    mine.stores.push(row!.id);
    return row!;
  };
  /** The names of my rows in a pill, whatever else the database holds. */
  const listed = async (tab: "distilleries" | "finishes" | "stores", field: "location" | "registry" | "type", ownerId = owner) =>
    (await q.listMissing(ownerId, tab, field, 0, 500)).map((row) => row.name).filter((name) => name.startsWith("Mq ")).sort();

  beforeAll(async () => {
    if (new URL(url!).pathname !== "/rickhouse_housekeeping_test") {
      throw new Error("Housekeeping integration tests require rickhouse_housekeeping_test");
    }
    process.env.SESSION_SECRET ??= "x".repeat(40);
    q = await import("@/lib/housekeeping/missing-queries");
    p = await import("@/lib/housekeeping/patch-reference");
    dismissals = await import("@/lib/housekeeping/dismissals");
    ({ db } = await import("@/db"));
    const accounts = await db.select().from(users).where(inArray(users.username, ["admin", "member"]));
    owner = accounts.find((row) => row.username === "admin")!.id;
    other = accounts.find((row) => row.username === "member")!.id;
    baseline = await q.countMissing(owner);
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(housekeepingDismissals).where(inArray(housekeepingDismissals.ownerId, [owner, other]));
    if (mine.distilleries.length) await db.delete(distilleries).where(inArray(distilleries.id, mine.distilleries));
    if (mine.finishes.length) await db.delete(finishes).where(inArray(finishes.id, mine.finishes));
    if (mine.stores.length) await db.delete(stores).where(inArray(stores.id, mine.stores));
    if (mine.companies.length) await db.delete(companies).where(inArray(companies.id, mine.companies));
  });

  describe("what is listed", () => {
    it("lists a distillery with no city, state or region, never one with any of them, a placeholder, or another account's", async () => {
      const bare = await distillery();
      await distillery({ city: "Frankfort" });
      await distillery({ state: "KY" });
      await distillery({ country: "Scotland", region: "Speyside" });
      await distillery({ disclosure: "undisclosed" });
      await distillery({ city: "   " });
      await distillery({}, other);
      const names = await listed("distilleries", "location");
      expect(names).toContain(bare.name);
      // Only the bare one and the one with a blank-spaces city qualify among mine.
      expect(names).toHaveLength(2);
      expect(await listed("distilleries", "location", other)).toHaveLength(1);
    });

    it("asks for a DSP number of a living US distillery and a NOM number of a living Mexican one, and of no other", async () => {
      const before = new Set(mine.distilleries);
      const us = await distillery({ city: "Bardstown" });
      const usWithNumber = await distillery({ city: "Bardstown", dspNumber: "DSP-KY-1" });
      const mexico = await distillery({ city: "Tequila", country: "Mexico" });
      const mexicoWithNumber = await distillery({ city: "Tequila", country: "Mexico", nomNumber: "1234" });
      // A DSP number on a Mexican distillery does not answer for its missing NOM.
      const mexicoWrongNumber = await distillery({ city: "Tequila", country: "Mexico", dspNumber: "DSP-X" });
      await distillery({ city: "Dufftown", country: "Scotland" });
      await distillery({ city: "Gone", isDefunct: true });
      await distillery({ city: "Hidden", disclosure: "undisclosed" });
      const fresh = new Set((await db.select().from(distilleries).where(inArray(distilleries.id, mine.distilleries.filter((id) => !before.has(id))))).map((row) => row.name));
      const names = (await listed("distilleries", "registry")).filter((name) => fresh.has(name));
      expect(names).toEqual([us.name, mexico.name, mexicoWrongNumber.name].sort());
      expect(names).not.toContain(usWithNumber.name);
      expect(names).not.toContain(mexicoWithNumber.name);
    });

    it("lists a finish whose type is still Other, and no other type", async () => {
      const unset = await finish();
      await finish({ finishType: "wine" });
      await finish({ finishType: "beer" }, owner);
      await finish({}, other);
      expect(await listed("finishes", "type")).toEqual([unset.name]);
    });

    it("lists a store with no city or state, and neither an online one nor one with a place", async () => {
      const bare = await store();
      await store({ isOnline: true });
      await store({ state: "IL" });
      await store({ city: "Chicago" });
      await store({}, other);
      expect(await listed("stores", "location")).toEqual([bare.name]);
    });

    it("leaves out what the owner marked Leave blank for that pill only, and counts and lists agree", async () => {
      const both = await distillery(); // no place, and a US distillery with no DSP number
      expect(await listed("distilleries", "location")).toContain(both.name);
      expect(await listed("distilleries", "registry")).toContain(both.name);
      await dismissals.dismiss(owner, q.missingScope("distilleries", "location"), String(both.id));
      expect(await listed("distilleries", "location")).not.toContain(both.name);
      expect(await listed("distilleries", "registry")).toContain(both.name);
      // Another account's mark does not hide mine.
      await dismissals.dismiss(other, q.missingScope("distilleries", "registry"), String(both.id));
      expect(await listed("distilleries", "registry")).toContain(both.name);

      const counts = await q.countMissing(owner);
      for (const [key, [tab, field]] of Object.entries({
        "distilleries:location": ["distilleries", "location"],
        "distilleries:registry": ["distilleries", "registry"],
        "finishes:type": ["finishes", "type"],
        "stores:location": ["stores", "location"],
      } as const)) {
        const all = await q.listMissing(owner, tab, field, 0, 5000);
        expect(counts[key], key).toBe(all.length);
        expect(counts[key]! - baseline[key]!, `${key} grew`).toBeGreaterThanOrEqual(0);
      }
    });

    it("counts a record missing two things once on its tab and under each pill", async () => {
      const before = await q.countMissing(owner);
      await distillery(); // a US distillery with no place and no DSP number
      await distillery({ city: "Bardstown" }); // only the number is missing
      const after = await q.countMissing(owner);
      expect(after["distilleries:location"]! - before["distilleries:location"]!).toBe(1);
      expect(after["distilleries:registry"]! - before["distilleries:registry"]!).toBe(2);
      expect(after["distilleries"]! - before["distilleries"]!).toBe(2);
      expect(after["finishes"]).toBe(after["finishes:type"]);
    });

    it("pages by offset and limit in name order, with what each is used by", async () => {
      await store();
      await store();
      const rows = await q.listMissing(owner, "stores", "location", 0, 500);
      const mineRows = rows.filter((row) => row.name.startsWith("Mq "));
      expect(mineRows.map((row) => row.name)).toEqual([...mineRows.map((row) => row.name)].sort((a, b) => a.localeCompare(b)));
      expect(mineRows[0]!.meta).toBe("0 bottles");
      expect((await q.listMissing(owner, "stores", "location", 1, 1))).toHaveLength(1);
      expect(await q.listMissing(owner, "stores", "location", 100000, 8)).toEqual([]);
    });

    it("says whether a record is the owner's", async () => {
      const mineRow = await finish();
      const theirs = await finish({}, other);
      expect(await q.missingBelongsTo(owner, "finishes", mineRow.id)).toBe(true);
      expect(await q.missingBelongsTo(owner, "finishes", theirs.id)).toBe(false);
    });
  });

  describe("saving a fix changes nothing else", () => {
    /** The row's columns by name, without the ones a save may legitimately move. */
    const without = <T extends Record<string, unknown>>(row: T, ...keys: string[]) => {
      const copy: Record<string, unknown> = { ...row };
      for (const key of keys) delete copy[key];
      return copy;
    };

    it("a distillery's place keeps its company, numbers, notes, defunct flag, founding year and other names", async () => {
      const [company] = await db.insert(companies).values({ ownerId: owner, name: nm("Co"), slug: slug(nm("co")) }).returning();
      mine.companies.push(company!.id);
      const before = await distillery({ companyId: company!.id, dspNumber: "DSP-KY-9", notes: "Tours daily", founded: 1870, isDefunct: true, country: "USA" });
      await db.insert(distilleryNames).values({ distilleryId: before.id, name: "Old Name", position: 0 });

      const result = await p.patchReference(owner, "distilleries", before.id, { city: "frankfort", state: "kentucky" });
      expect(result).toEqual({ ok: true });
      const [after] = await db.select().from(distilleries).where(eq(distilleries.id, before.id));
      // The place is normalised by the same rule the form uses.
      expect(after).toMatchObject({ city: "frankfort", state: "Kentucky" });
      expect(without(after!, "city", "state", "updatedAt")).toEqual(without(before, "city", "state", "updatedAt"));
      expect((await db.select().from(distilleryNames).where(eq(distilleryNames.distilleryId, before.id))).map((row) => row.name)).toEqual(["Old Name"]);
    });

    it("a DSP number is kept on a US distillery and a NOM number on a Mexican one, and nothing else moves", async () => {
      const us = await distillery({ city: "Bardstown", notes: "n" });
      expect(await p.patchReference(owner, "distilleries", us.id, { dspNumber: "DSP-KY-77" })).toEqual({ ok: true });
      const [usAfter] = await db.select().from(distilleries).where(eq(distilleries.id, us.id));
      expect(usAfter).toMatchObject({ dspNumber: "DSP-KY-77", city: "Bardstown", notes: "n" });

      const mx = await distillery({ city: "Tequila", country: "Mexico" });
      expect(await p.patchReference(owner, "distilleries", mx.id, { nomNumber: "1479" })).toEqual({ ok: true });
      const [mxAfter] = await db.select().from(distilleries).where(eq(distilleries.id, mx.id));
      expect(mxAfter).toMatchObject({ nomNumber: "1479", country: "Mexico", city: "Tequila" });
    });

    it("a Scotch distillery's region survives a fix to another field, and a placeholder is not turned into a named one", async () => {
      const scotch = await distillery({ country: "Scotland", region: "Speyside", city: "Dufftown" });
      await p.patchReference(owner, "distilleries", scotch.id, { notes: "Visited" });
      expect((await db.select().from(distilleries).where(eq(distilleries.id, scotch.id)))[0]).toMatchObject({ region: "Speyside", notes: "Visited", country: "Scotland" });
      const placeholder = await distillery({ disclosure: "undisclosed", state: "Indiana" });
      await p.patchReference(owner, "distilleries", placeholder.id, { city: "Lawrenceburg" });
      expect((await db.select().from(distilleries).where(eq(distilleries.id, placeholder.id)))[0]!.disclosure).toBe("undisclosed");
    });

    it("two fixes of one record at once both land, under the record lock", async () => {
      // The Location pill in one tab and the DSP pill in another: each loads the whole row and saves it back.
      const before = await distillery({ notes: "Race" });
      const [a, b] = await Promise.all([
        p.withRecordLock("distilleries", before.id, () => p.patchReference(owner, "distilleries", before.id, { city: "Bardstown", state: "Kentucky" })),
        p.withRecordLock("distilleries", before.id, () => p.patchReference(owner, "distilleries", before.id, { dspNumber: "DSP-KY-5" })),
      ]);
      expect([a, b]).toEqual([{ ok: true }, { ok: true }]);
      expect((await db.select().from(distilleries).where(eq(distilleries.id, before.id)))[0]).toMatchObject({ city: "Bardstown", state: "Kentucky", dspNumber: "DSP-KY-5", notes: "Race" });
    });

    it("many fixes at once do not use the app's connection pool up (the lock has a pool of its own)", { timeout: 20_000 }, async () => {
      // Twenty fixes of different records, each needing the main pool for its work while it holds its lock: with the
      // lock taken from the main pool (ten connections) they would all hold one and wait for another, for ever.
      const targets = await Promise.all(Array.from({ length: 20 }, () => distillery()));
      const results = await Promise.all(
        targets.map((target) =>
          p.withRecordLock("distilleries", target.id, async () => (await db.select({ id: distilleries.id }).from(distilleries).where(eq(distilleries.id, target.id))).length),
        ),
      );
      expect(results).toEqual(Array(20).fill(1));
    });

    it("a fix that cannot get the record lock gives up with RecordBusy instead of waiting for ever", async () => {
      const target = await distillery();
      const holder = p.withRecordLock("distilleries", target.id, () => new Promise((resolve) => setTimeout(resolve, 1200)));
      await new Promise((resolve) => setTimeout(resolve, 150));
      await expect(p.withRecordLock("distilleries", target.id, async () => "never", "300ms")).rejects.toBeInstanceOf(p.RecordBusy);
      await holder;
      // Free again once the holder is done.
      expect(await p.withRecordLock("distilleries", target.id, async () => "ok", "300ms")).toBe("ok");
    });

    it("a fix applies the admin form's own rules to the whole row: a stray region on a US distillery is cleared", async () => {
      const stray = await distillery({ city: "Bardstown", region: "Speyside" });
      expect(await listed("distilleries", "location")).not.toContain(stray.name); // a region counts as a place today
      expect(await p.patchReference(owner, "distilleries", stray.id, { dspNumber: "DSP-KY-6" })).toEqual({ ok: true });
      expect((await db.select().from(distilleries).where(eq(distilleries.id, stray.id)))[0]).toMatchObject({ region: null, dspNumber: "DSP-KY-6", city: "Bardstown" });
    });

    it("a record the form would refuse over another field reports that field", async () => {
      const bad = await store({ url: "not-a-link" });
      const result = await p.patchReference(owner, "stores", bad.id, { city: "Chicago" });
      expect(result).toMatchObject({ ok: false, fieldErrors: { url: expect.any(String) } });
      expect((await db.select().from(stores).where(eq(stores.id, bad.id)))[0]!.city).toBeNull();
    });

    it("a finish's type changes and its notes stay", async () => {
      const before = await finish({ notes: "Toasted" });
      expect(await p.patchReference(owner, "finishes", before.id, { finishType: "wine" })).toEqual({ ok: true });
      const [after] = await db.select().from(finishes).where(eq(finishes.id, before.id));
      expect(after).toMatchObject({ finishType: "wine", notes: "Toasted", name: before.name, slug: before.slug });
    });

    it("a store's place keeps its link, notes and slug, and 'online' can be set instead", async () => {
      const before = await store({ url: "https://example.com", notes: "Back room" });
      expect(await p.patchReference(owner, "stores", before.id, { city: "Chicago", state: "IL" })).toEqual({ ok: true });
      const [after] = await db.select().from(stores).where(eq(stores.id, before.id));
      expect(after).toMatchObject({ city: "Chicago", state: "Illinois", url: "https://example.com", notes: "Back room", slug: before.slug, isOnline: false });
      const web = await store();
      expect(await p.patchReference(owner, "stores", web.id, { isOnline: true })).toEqual({ ok: true });
      expect((await db.select().from(stores).where(eq(stores.id, web.id)))[0]!.isOnline).toBe(true);
    });

    it("a store given a place another store already has is refused, with where to merge them", async () => {
      // Only a store with a country can collide: two null countries are never equal to Postgres, which is why
      // same-name US stores slip through and are found by Duplicates instead.
      const name = nm("Twin");
      await store({ city: "Toronto", state: "Ontario", country: "Canada" }, owner, name);
      const bare = await store({ country: "Canada" }, owner, name);
      const result = await p.patchReference(owner, "stores", bare.id, { city: "Toronto", state: "Ontario" });
      expect(result).toMatchObject({ ok: false });
      expect((result as { error: string }).error).toMatch(/Duplicates/);
      expect((await db.select().from(stores).where(eq(stores.id, bare.id)))[0]!.city).toBeNull();
    });

    it("refuses another account's record, a record that is gone, and a value the form would refuse", async () => {
      const theirs = await finish({}, other);
      expect(await p.patchReference(owner, "finishes", theirs.id, { finishType: "wine" })).toMatchObject({ ok: false, error: "That no longer exists." });
      expect((await db.select().from(finishes).where(eq(finishes.id, theirs.id)))[0]!.finishType).toBe("other");
      expect(await p.patchReference(owner, "stores", 2_000_000_000, { city: "X" })).toMatchObject({ ok: false });
      const mineFinish = await finish();
      expect(await p.patchReference(owner, "finishes", mineFinish.id, { finishType: "bogus" })).toMatchObject({ ok: false });
      expect((await db.select().from(finishes).where(eq(finishes.id, mineFinish.id)))[0]!.finishType).toBe("other");
    });
  });
});
