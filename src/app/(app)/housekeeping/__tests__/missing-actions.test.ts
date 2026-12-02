import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
const requireSession = vi.fn(async () => ({ id: 42 }));
vi.mock("@/lib/auth", () => ({ requireSession: () => requireSession() }));
const missingBelongsTo = vi.fn(async (..._args: unknown[]) => true);
const stillLacking = vi.fn(async (..._args: unknown[]) => ({ country: "USA" }) as { country: string | null } | null);
vi.mock("@/lib/housekeeping/missing-queries", () => ({
  missingBelongsTo: (...args: unknown[]) => missingBelongsTo(...args),
  stillLacking: (...args: unknown[]) => stillLacking(...args),
  missingScope: (tab: string, field: string) => `missing:${tab}:${field}`,
}));
const patchReference = vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; error?: string; fieldErrors?: Record<string, string> });
vi.mock("@/lib/housekeeping/patch-reference", () => ({
  patchReference: (...args: unknown[]) => patchReference(...args),
  // The lock only matters against a real database; here the work just runs.
  withRecordLock: (_tab: string, _id: number, run: () => Promise<unknown>) => run(),
  RecordBusy: class RecordBusy extends Error {},
}));
const dismiss = vi.fn(async (..._args: unknown[]) => {});
vi.mock("@/lib/housekeeping/dismissals", () => ({ dismiss: (...args: unknown[]) => dismiss(...args) }));
vi.mock("@/db/schema", () => ({ FINISH_TYPES: ["wood", "wine", "fortified", "beer", "spirit", "other"] }));
const patchLabelRow = vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; error?: string });
const patchBottleRow = vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; error?: string });
vi.mock("@/lib/bulk-editor/rows", () => ({
  patchLabelRow: (...args: unknown[]) => patchLabelRow(...args),
  patchBottleRow: (...args: unknown[]) => patchBottleRow(...args),
}));
const labelAgeContext = vi.fn(
  async (..._args: unknown[]) =>
    ({ group: "whiskey", kind: "american", slug: "bourbon", isAgedGin: false, values: {} }) as {
      group: string;
      kind: string | null;
      slug: string | null;
      isAgedGin: boolean;
      values: Record<string, unknown>;
    } | null,
);
vi.mock("@/lib/housekeeping/missing-record-queries", () => ({
  labelAgeContext: (...args: unknown[]) => labelAgeContext(...args),
}));

import { fixMissingAction, leaveBlankAction } from "../missing-actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireSession.mockResolvedValue({ id: 42 });
  missingBelongsTo.mockResolvedValue(true);
  stillLacking.mockResolvedValue({ country: "USA" });
  patchReference.mockResolvedValue({ ok: true });
});

type FixInput = Parameters<typeof fixMissingAction>[0];
const fix = (input: Record<string, unknown>) =>
  fixMissingAction({ tab: "distilleries", field: "location", id: 7, name: "Old Forester", values: { city: "Frankfort", state: "KY" }, ...input } as unknown as FixInput);
const leave = (input: Record<string, unknown>) =>
  leaveBlankAction({ tab: "finishes", field: "type", id: 7, name: "Old Forester", ...input } as Parameters<typeof leaveBlankAction>[0]);

describe("fixMissingAction", () => {
  it("uses the signed-in account for every collaborator call, never anything from the request", async () => {
    await fix({ ownerId: 99, values: { city: "Frankfort", state: "KY", ownerId: 99 } });
    for (const mock of [missingBelongsTo, stillLacking, patchReference]) {
      expect(mock.mock.calls.length).toBeGreaterThan(0);
      for (const args of mock.mock.calls) {
        expect(args[0]).toBe(42);
        expect(args).not.toContain(99);
      }
    }
    expect(patchReference).toHaveBeenCalledWith(42, "distilleries", 7, { city: "Frankfort", state: "KY" });
  });

  it.each([
    ["unknown tab", { tab: "bogus" }],
    ["field from another tab", { tab: "finishes", field: "location" }],
    ["id 0", { id: 0 }],
    ["id -1", { id: -1 }],
    ["id 2.5", { id: 2.5 }],
    ["id as a string", { id: "7" }],
    ["values missing", { values: undefined }],
    ["values null", { values: null }],
    ["values an array", { values: [] }],
  ])("refuses %s without touching anything", async (_label, input) => {
    const result = await fix(input);
    expect(result.ok).toBe(false);
    expect(patchReference).not.toHaveBeenCalled();
    expect(missingBelongsTo).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("says the record is gone, and saves nothing, when it is not the account's", async () => {
    missingBelongsTo.mockResolvedValue(false);
    expect(await fix({})).toEqual({ ok: false, error: "That record is gone." });
    expect(patchReference).not.toHaveBeenCalled();
  });

  it("says it was filled in since the page loaded, and saves nothing, when it no longer lacks the field", async () => {
    stillLacking.mockResolvedValue(null);
    const result = await fix({});
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: expect.stringContaining("filled in since this page loaded") });
    expect(patchReference).not.toHaveBeenCalled();
  });

  describe("distilleries location", () => {
    it("saves city and state", async () => {
      expect(await fix({})).toMatchObject({ ok: true });
      expect(patchReference).toHaveBeenCalledWith(42, "distilleries", 7, { city: "Frankfort", state: "KY" });
    });

    it("accepts a city alone", async () => {
      await fix({ values: { city: "Frankfort", state: "" } });
      expect(patchReference).toHaveBeenCalledWith(42, "distilleries", 7, { city: "Frankfort", state: "" });
    });

    it("refuses both blank, saving nothing", async () => {
      const result = await fix({ values: { city: "  ", state: "" } });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("city or a state") });
      expect(patchReference).not.toHaveBeenCalled();
    });

    it("refuses a 100-character city, saving nothing", async () => {
      const result = await fix({ values: { city: "x".repeat(100), state: "" } });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("too long") });
      expect(patchReference).not.toHaveBeenCalled();
    });
  });

  describe("stores location", () => {
    it("saves online as isOnline only", async () => {
      await fix({ tab: "stores", id: 5, values: { isOnline: true } });
      expect(patchReference).toHaveBeenCalledWith(42, "stores", 5, { isOnline: true });
    });

    it("does not treat a string 'yes' as online, and falls to the blank-place error", async () => {
      const result = await fix({ tab: "stores", id: 5, values: { isOnline: "yes", city: "", state: "" } });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("city or a state") });
      expect(patchReference).not.toHaveBeenCalled();
    });
  });

  describe("distilleries registry", () => {
    it("writes a DSP number for a USA distillery", async () => {
      await fix({ field: "registry", values: { number: "DSP-KY-1" } });
      expect(patchReference).toHaveBeenCalledWith(42, "distilleries", 7, { dspNumber: "DSP-KY-1" });
    });

    it("writes a NOM number for a Mexico distillery", async () => {
      stillLacking.mockResolvedValue({ country: "Mexico" });
      await fix({ field: "registry", values: { number: "NOM-1" } });
      expect(patchReference).toHaveBeenCalledWith(42, "distilleries", 7, { nomNumber: "NOM-1" });
    });

    it("refuses a country with no DSP or NOM, saving nothing", async () => {
      stillLacking.mockResolvedValue({ country: "Scotland" });
      const result = await fix({ field: "registry", values: { number: "X" } });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("no DSP or NOM") });
      expect(patchReference).not.toHaveBeenCalled();
    });

    it("refuses a blank number, saving nothing", async () => {
      const result = await fix({ field: "registry", values: { number: "   " } });
      expect(result).toEqual({ ok: false, error: "Enter the DSP number." });
      expect(patchReference).not.toHaveBeenCalled();
    });

    it("reads only number, ignoring a dspNumber key in values", async () => {
      await fix({ field: "registry", values: { dspNumber: "HACK", number: "DSP-KY-2" } });
      expect(patchReference).toHaveBeenCalledWith(42, "distilleries", 7, { dspNumber: "DSP-KY-2" });
    });
  });

  describe("finishes type", () => {
    it("saves a chosen type", async () => {
      await fix({ tab: "finishes", field: "type", values: { finishType: "wine" } });
      expect(patchReference).toHaveBeenCalledWith(42, "finishes", 7, { finishType: "wine" });
    });

    it("tells the user to use Leave as Other for 'other', saving nothing", async () => {
      const result = await fix({ tab: "finishes", field: "type", values: { finishType: "other" } });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Leave as Other") });
      expect(patchReference).not.toHaveBeenCalled();
    });

    it.each([["bogus"], [undefined]])("refuses %s with 'Choose a type.'", async (finishType) => {
      const result = await fix({ tab: "finishes", field: "type", values: { finishType } });
      expect(result).toEqual({ ok: false, error: "Choose a type." });
      expect(patchReference).not.toHaveBeenCalled();
    });

    it("never passes unknown keys like notes or name through to the save", async () => {
      await fix({ tab: "finishes", field: "type", values: { finishType: "beer", notes: "secret", name: "Other" } });
      expect(patchReference).toHaveBeenCalledWith(42, "finishes", 7, { finishType: "beer" });
    });
  });

  describe("on success and failure of the save", () => {
    it("returns a message with the tidied name and refreshes the page", async () => {
      const result = await fix({ name: "  Spaced   Name " });
      expect(result).toEqual({ ok: true, message: "Saved “Spaced Name”." });
      expect(revalidatePath).toHaveBeenCalledWith("/housekeeping");
    });

    it("falls back to 'that record' when there is no name", async () => {
      expect(await fix({ name: undefined })).toEqual({ ok: true, message: "Saved “that record”." });
    });

    it("returns a failed save as-is, without refreshing", async () => {
      patchReference.mockResolvedValue({ ok: false, error: "x" });
      expect(await fix({})).toEqual({ ok: false, error: "x" });
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it("returns the generic error for a thrown save, without leaking the message", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      patchReference.mockRejectedValue(new Error("connection refused to db.internal:5432"));
      const result = await fix({});
      expect(result).toEqual({ ok: false, error: "That did not save. Try again." });
      expect(JSON.stringify(result)).not.toContain("db.internal");
      expect(revalidatePath).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });
});

describe("leaveBlankAction", () => {
  it("uses the signed-in account, never an owner from the request", async () => {
    await leave({ ownerId: 99 });
    expect(missingBelongsTo).toHaveBeenCalledWith(42, "finishes", 7);
    expect(dismiss).toHaveBeenCalledWith(42, "missing:finishes:type", "7");
    for (const mock of [missingBelongsTo, dismiss]) {
      for (const args of mock.mock.calls) expect(args).not.toContain(99);
    }
  });

  it.each([
    ["unknown tab", { tab: "bogus" }],
    ["field from another tab", { tab: "stores", field: "type" }],
    ["id 0", { id: 0 }],
    ["id -1", { id: -1 }],
    ["id 2.5", { id: 2.5 }],
    ["id as a string", { id: "7" }],
  ])("refuses %s without calling dismiss", async (_label, input) => {
    expect((await leave(input)).ok).toBe(false);
    expect(dismiss).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("says the record is gone, and dismisses nothing, when it is not the account's", async () => {
    missingBelongsTo.mockResolvedValue(false);
    expect(await leave({})).toEqual({ ok: false, error: "That record is gone." });
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("remembers the blank under the real scope and id, and refreshes the page", async () => {
    const result = await leave({ name: "Old Forester" });
    expect(dismiss).toHaveBeenCalledWith(42, "missing:finishes:type", "7");
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("won’t be listed again") });
    expect(result).toMatchObject({ message: expect.stringContaining("“Old Forester”") });
    expect(revalidatePath).toHaveBeenCalledWith("/housekeeping");
  });

  it("returns the generic error for a thrown dismiss, without leaking the message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    dismiss.mockRejectedValue(new Error("connection refused to db.internal:5432"));
    const result = await leave({});
    expect(result).toEqual({ ok: false, error: "That did not save. Try again." });
    expect(JSON.stringify(result)).not.toContain("db.internal");
    expect(revalidatePath).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("reads a place with no city or state keys as blank, not as too long", async () => {
    const result = await fixMissingAction({ tab: "stores", field: "location", id: 7, values: {} });
    expect(result).toMatchObject({ ok: false });
    expect((result as { error: string }).error).toMatch(/city or a state/);
    expect(patchReference).not.toHaveBeenCalled();
  });

  it("says so when the save is refused over a field this page does not edit, and passes on a problem in its own field as it is", async () => {
    patchReference.mockResolvedValueOnce({ ok: false, error: "Must start with http:// or https://", fieldErrors: { url: "Must start with http:// or https://" } });
    const outside = await fixMissingAction({ tab: "stores", field: "location", id: 7, values: { city: "Chicago", state: "IL" } });
    expect(outside).toMatchObject({ ok: false });
    expect((outside as { error: string }).error).toMatch(/url field.*Admin/);
    patchReference.mockResolvedValueOnce({ ok: false, error: "Keep this under 80 characters.", fieldErrors: { city: "Keep this under 80 characters." } });
    const own = await fixMissingAction({ tab: "stores", field: "location", id: 7, values: { city: "Chicago", state: "IL" } });
    expect(own).toEqual({ ok: false, error: "Keep this under 80 characters." });
  });

  it("says the record is busy when another fix of it is still running, and saves nothing", async () => {
    const { RecordBusy } = await import("@/lib/housekeeping/patch-reference");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (patchReference as any).mockImplementationOnce(async () => {
      throw new RecordBusy();
    });
    const result = await fixMissingAction({ tab: "finishes", field: "type", id: 7, values: { finishType: "wine" } });
    expect(result).toEqual({ ok: false, error: "That record is being changed right now. Try again in a moment." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("fixMissingAction on record tabs", () => {
  const recordFix = (input: Record<string, unknown>) =>
    fixMissingAction({ tab: "labels", field: "msrp", id: 7, name: "Old Forester", values: { msrp: "55" }, ...input } as unknown as FixInput);

  it("saves a label MSRP through the partial save, not the admin form", async () => {
    const result = await recordFix({ name: "  Spaced   Name " });
    expect(patchLabelRow).toHaveBeenCalledWith(42, 7, { msrp: "55" });
    expect(patchReference).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, message: "Saved “Spaced Name”." });
    expect(revalidatePath).toHaveBeenCalledWith("/housekeeping");
  });

  it("saves a bottle price paid", async () => {
    await recordFix({ tab: "bottles", field: "price", values: { pricePaid: "50" } });
    expect(patchBottleRow).toHaveBeenCalledWith(42, 7, { pricePaid: "50" });
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("saves a bottle gift as acquisition only", async () => {
    await recordFix({ tab: "bottles", field: "price", values: { gift: true } });
    expect(patchBottleRow).toHaveBeenCalledWith(42, 7, { acquisition: "gift" });
  });

  it("saves a bottle store as a number", async () => {
    await recordFix({ tab: "bottles", field: "store", values: { storeId: "12" } });
    expect(patchBottleRow).toHaveBeenCalledWith(42, 7, { storeId: 12 });
  });

  it("saves a bottle acquisition date", async () => {
    await recordFix({ tab: "bottles", field: "date", values: { dateAcquired: "2024-05-01" } });
    expect(patchBottleRow).toHaveBeenCalledWith(42, 7, { dateAcquired: "2024-05-01" });
  });

  it("says gone, saving nothing, when the record is not the account's", async () => {
    missingBelongsTo.mockResolvedValueOnce(false);
    expect(await recordFix({})).toEqual({ ok: false, error: "That record is gone." });
    expect(patchLabelRow).not.toHaveBeenCalled();
    expect(patchBottleRow).not.toHaveBeenCalled();
  });

  it("says filled in since, saving nothing, when the field is no longer lacking", async () => {
    stillLacking.mockResolvedValueOnce(null);
    const result = await recordFix({ tab: "bottles", field: "price", values: { pricePaid: "50" } });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("filled in since this page loaded") });
    expect(patchBottleRow).not.toHaveBeenCalled();
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("passes a refused partial save back as it is, without refreshing", async () => {
    patchBottleRow.mockResolvedValueOnce({ ok: false, error: "Enter a valid price." });
    const result = await recordFix({ tab: "bottles", field: "price", values: { pricePaid: "50" } });
    expect(result).toEqual({ ok: false, error: "Enter a valid price." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  describe("labels age", () => {
    const ageFix = (values: Record<string, unknown>) => recordFix({ field: "age", values });

    it("saves years for a whiskey label", async () => {
      await ageFix({ ageYears: "4" });
      expect(patchLabelRow).toHaveBeenCalledWith(42, 7, { ageYears: "4" });
    });

    it("refuses years for a blanco, saving nothing, and says months", async () => {
      labelAgeContext.mockResolvedValueOnce({ group: "agave", kind: "tequila", slug: "blanco", isAgedGin: false, values: { tequilaClass: "blanco" } });
      const result = await ageFix({ ageYears: "1" });
      expect(result).toEqual({ ok: false, error: "This label takes its age in months, not years." });
      expect(patchLabelRow).not.toHaveBeenCalled();
    });

    it("saves months for a blanco as a number", async () => {
      labelAgeContext.mockResolvedValueOnce({ group: "agave", kind: "tequila", slug: "blanco", isAgedGin: false, values: { tequilaClass: "blanco" } });
      await ageFix({ ageMonths: "6" });
      expect(patchLabelRow).toHaveBeenCalledWith(42, 7, { ageMonths: 6 });
    });

    it("says gone when the label has no age context", async () => {
      labelAgeContext.mockResolvedValueOnce(null);
      expect(await ageFix({ ageYears: "4" })).toEqual({ ok: false, error: "That record is gone." });
      expect(patchLabelRow).not.toHaveBeenCalled();
    });
  });

  it("sends only the pill's own keys to the save", async () => {
    await recordFix({ values: { msrp: "5", proof: "99", name: "x" } });
    expect(patchLabelRow).toHaveBeenCalledWith(42, 7, { msrp: "5" });
  });
});

describe("leaveBlankAction on record tabs", () => {
  // An earlier test makes dismiss reject; clearAllMocks keeps that, so put the save back to succeeding here.
  beforeEach(() => dismiss.mockResolvedValue(undefined));

  it("remembers a blank label age under its scope and id", async () => {
    const result = await leaveBlankAction({ tab: "labels", field: "age", id: 7, name: "Old Forester" });
    expect(dismiss).toHaveBeenCalledWith(42, "missing:labels:age", "7");
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("“Old Forester”") });
    expect(revalidatePath).toHaveBeenCalledWith("/housekeeping");
  });

  it("remembers a blank bottle price under its scope and id", async () => {
    await leaveBlankAction({ tab: "bottles", field: "price", id: 7, name: "Old Forester" });
    expect(dismiss).toHaveBeenCalledWith(42, "missing:bottles:price", "7");
  });
});
