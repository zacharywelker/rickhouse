import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
const requireSession = vi.fn(async () => ({ id: 42 }));
vi.mock("@/lib/auth", () => ({ requireSession: () => requireSession() }));
const patchLabelRow = vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; error?: string });
vi.mock("@/lib/bulk-editor/rows", () => ({ patchLabelRow: (...args: unknown[]) => patchLabelRow(...args) }));
const loadLinks = vi.fn(async (..._args: unknown[]) => ({
  distilleries: [{ id: 5, label: "Old Dist", amount: "", inferred: false }],
  mashbills: [{ id: 8, label: "Old Mash", amount: "", distilleryId: null }],
  finishes: [{ id: 3, label: "Port", amount: "" }],
  ingredients: [],
}));
vi.mock("@/lib/expressions/form-data", () => ({ loadLinks: (...args: unknown[]) => loadLinks(...args) }));
const missingBelongsTo = vi.fn(async (..._args: unknown[]) => true as boolean);
const stillLacking = vi.fn(async (..._args: unknown[]) => ({ country: null }) as { country: string | null } | null);
vi.mock("@/lib/housekeeping/missing-queries", () => ({
  missingBelongsTo: (...args: unknown[]) => missingBelongsTo(...args),
  stillLacking: (...args: unknown[]) => stillLacking(...args),
}));
const suggestionToAccept = vi.fn(
  async (..._args: unknown[]) => null as { distilleryIds?: number[]; mashbillIds?: number[] } | null,
);
vi.mock("@/lib/housekeeping/missing-record-queries", () => ({
  suggestionToAccept: (...args: unknown[]) => suggestionToAccept(...args),
}));
vi.mock("@/lib/housekeeping/patch-reference", () => ({
  // The lock only matters against a real database; here the work just runs.
  withRecordLock: (_tab: string, _id: number, run: () => Promise<unknown>) => run(),
  RecordBusy: class RecordBusy extends Error {},
}));

// The db fake: every select chain resolves to `selectRows`, set per test.
let selectRows: unknown[] = [];
function whereOf() {
  return Object.assign(Promise.resolve(selectRows), { limit: () => Promise.resolve(selectRows) });
}
const dbSelect = vi.fn((..._args: unknown[]) => ({
  from: () => ({ innerJoin: () => ({ where: whereOf }), where: whereOf }),
}));
vi.mock("@/db", () => ({ db: { select: (...args: unknown[]) => dbSelect(...args) } }));
vi.mock("@/db/schema", () => ({ categories: {}, distilleries: {}, expressions: {}, mashbills: {} }));
const inArrayFn = vi.fn((..._args: unknown[]) => 0);
vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => args,
  eq: () => 0,
  inArray: (...args: unknown[]) => inArrayFn(...args),
}));
const distilleryOptions = vi.fn(async (..._args: unknown[]) => [{ value: 1, label: "D" }]);
const mashbillOptions = vi.fn(async (..._args: unknown[]) => [{ value: 2, label: "M" }]);
vi.mock("@/lib/admin/registry", () => ({
  REFERENCE_OPTION_LOADERS: {
    distilleries: (...args: unknown[]) => distilleryOptions(...args),
    mashbills: (...args: unknown[]) => mashbillOptions(...args),
  },
}));
const categoryFieldGroups = vi.fn(async () => ({ 7: "whiskey" }) as Record<number, string>);
const categoryKindsById = vi.fn(async () => ({ 7: "american" }) as Record<number, string>);
vi.mock("@/lib/expressions/queries", () => ({
  categoryFieldGroups: () => categoryFieldGroups(),
  categoryKindsById: () => categoryKindsById(),
}));
vi.mock("@/lib/expressions/rules", () => ({
  isSingleMaltCategory: (slug: string) => slug === "single-malt",
}));

import { RecordBusy } from "@/lib/housekeeping/patch-reference";
import { acceptSuggestionAction, labelPickerAction, saveLinkChoiceAction } from "../missing-link-actions";

const BAD_REQUEST = { ok: false, error: "That request did not make sense. Reload the page and try again." };
const GONE = { ok: false, error: "That label is gone." };
const BUSY = { ok: false, error: "That label is being changed right now. Try again in a moment." };
const GENERIC = { ok: false, error: "That did not save. Try again." };

beforeEach(() => {
  vi.clearAllMocks();
  requireSession.mockResolvedValue({ id: 42 });
  missingBelongsTo.mockResolvedValue(true);
  stillLacking.mockResolvedValue({ country: null });
  suggestionToAccept.mockResolvedValue(null);
  patchLabelRow.mockResolvedValue({ ok: true });
  loadLinks.mockResolvedValue({
    distilleries: [{ id: 5, label: "Old Dist", amount: "", inferred: false }],
    mashbills: [{ id: 8, label: "Old Mash", amount: "", distilleryId: null }],
    finishes: [{ id: 3, label: "Port", amount: "" }],
    ingredients: [],
  });
  selectRows = [];
  inArrayFn.mockReturnValue(0);
});

type Body = {
  distilleries: { id: number; inferred: boolean }[];
  mashbills: { id: number; distilleryId: number | null; inferred: boolean }[];
  finishes: { id: number }[];
};
const bodyOfCall = (n = 0) => patchLabelRow.mock.calls[n]![2] as Body;

const accept = (input: Record<string, unknown>) =>
  acceptSuggestionAction({ field: "distillery", id: 7, name: "Old Dist", ...input } as unknown as Parameters<
    typeof acceptSuggestionAction
  >[0]);
const pick = (input: Record<string, unknown>) =>
  labelPickerAction({ field: "distillery", id: 7, ...input } as unknown as Parameters<typeof labelPickerAction>[0]);
const choose = (input: Record<string, unknown>) =>
  saveLinkChoiceAction({ field: "distillery", id: 7, name: "Old Dist", rows: [], ...input } as unknown as Parameters<
    typeof saveLinkChoiceAction
  >[0]);

const expectNothingSaved = () => {
  expect(patchLabelRow).not.toHaveBeenCalled();
  expect(revalidatePath).not.toHaveBeenCalled();
};

describe("acceptSuggestionAction", () => {
  it("uses the signed-in account 42 for every collaborator and ignores an ownerId in the input", async () => {
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    await accept({ ownerId: 99 });
    expect(requireSession).toHaveBeenCalled();
    expect(missingBelongsTo).toHaveBeenCalledWith(42, "labels", 7);
    expect(stillLacking).toHaveBeenCalledWith(42, "labels", "distillery", 7);
    expect(suggestionToAccept).toHaveBeenCalledWith(42, "distillery", 7);
    expect(loadLinks).toHaveBeenCalledWith(7);
    expect(patchLabelRow.mock.calls[0]![0]).toBe(42);
    for (const mock of [missingBelongsTo, stillLacking, suggestionToAccept, loadLinks, patchLabelRow]) {
      for (const args of mock.mock.calls) expect(args).not.toContain(99);
    }
  });

  it.each([
    ["field msrp", { field: "msrp" }],
    ["empty field", { field: "" }],
    ["id 0", { id: 0 }],
    ["id -1", { id: -1 }],
    ["id 2.5", { id: 2.5 }],
    ["id as a string", { id: "7" }],
  ])("refuses %s without touching anything", async (_label, input) => {
    const result = await accept(input);
    expect(result).toEqual(BAD_REQUEST);
    expect(missingBelongsTo).not.toHaveBeenCalled();
    expect(stillLacking).not.toHaveBeenCalled();
    expect(suggestionToAccept).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("refuses a missing input without touching anything", async () => {
    expect(await acceptSuggestionAction(undefined as never)).toEqual(BAD_REQUEST);
    expect(missingBelongsTo).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("says the label is gone, and saves nothing, when it is not the account's", async () => {
    missingBelongsTo.mockResolvedValue(false);
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    expect(await accept({})).toEqual(GONE);
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("says it was filled in since the page loaded, and saves nothing, when the field is no longer lacking", async () => {
    stillLacking.mockResolvedValue(null);
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    const result = await accept({});
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("filled in since this page loaded") });
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("says there is nothing to accept, and saves nothing, when no suggestion resolves", async () => {
    suggestionToAccept.mockResolvedValue(null);
    const result = await accept({});
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("nothing to accept") });
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("links the suggested distilleries as inferred, keeps the loaded mashbills and finishes, and refreshes", async () => {
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11, 12] });
    const result = await accept({ name: "  Spaced   Name " });
    expect(result).toEqual({ ok: true, message: "Saved “Spaced Name”." });
    expect(revalidatePath).toHaveBeenCalledWith("/housekeeping");
    expect(patchLabelRow).toHaveBeenCalledTimes(1);
    expect(patchLabelRow.mock.calls[0]![1]).toBe(7);
    const body = bodyOfCall();
    expect(body.distilleries.map((row) => row.id)).toEqual([11, 12]);
    expect(body.distilleries.every((row) => row.inferred === true)).toBe(true);
    expect(body.mashbills.map((row) => row.id)).toEqual([8]);
    expect(body.finishes.map((row) => row.id)).toEqual([3]);
  });

  it("says 'that label' when there is no name", async () => {
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    expect(await accept({ name: undefined })).toEqual({ ok: true, message: "Saved “that label”." });
  });

  it("links the suggested mashbill with no distillery, keeps the loaded distilleries and finishes", async () => {
    suggestionToAccept.mockResolvedValue({ mashbillIds: [21] });
    const result = await accept({ field: "mashbill" });
    expect(result).toMatchObject({ ok: true });
    expect(suggestionToAccept).toHaveBeenCalledWith(42, "mashbill", 7);
    const body = bodyOfCall();
    expect(body.mashbills.map((row) => row.id)).toEqual([21]);
    expect(body.mashbills[0]!.distilleryId).toBeNull();
    // As for a distillery, a suggestion is something worked out, not stated on the label.
    expect(body.mashbills[0]!.inferred).toBe(true);
    expect(body.distilleries.map((row) => row.id)).toEqual([5]);
    expect(body.finishes.map((row) => row.id)).toEqual([3]);
  });

  it("takes the ids only from suggestionToAccept, never from the input", async () => {
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11, 12] });
    await accept({ distilleryIds: [99], rows: [{ id: 99 }] });
    expect(JSON.stringify(patchLabelRow.mock.calls[0])).not.toContain("99");
    expect(bodyOfCall().distilleries.map((row) => row.id)).toEqual([11, 12]);
  });

  it("returns a refused save as it is, without refreshing", async () => {
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    patchLabelRow.mockResolvedValue({ ok: false, error: "x" });
    expect(await accept({})).toEqual({ ok: false, error: "x" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("says the label is being changed when another save holds its lock", async () => {
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    patchLabelRow.mockRejectedValue(new RecordBusy());
    expect(await accept({})).toEqual(BUSY);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns the generic error for a thrown save, without leaking the message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    suggestionToAccept.mockResolvedValue({ distilleryIds: [11] });
    patchLabelRow.mockRejectedValue(new Error("connection refused to db.internal:5432"));
    const result = await accept({});
    expect(result).toEqual(GENERIC);
    expect(JSON.stringify(result)).not.toContain("db.internal");
    expect(revalidatePath).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("labelPickerAction", () => {
  it.each([
    ["field msrp", { field: "msrp" }],
    ["id 0", { id: 0 }],
    ["id as a string", { id: "7" }],
  ])("returns null for %s without reading the database", async (_label, input) => {
    selectRows = [{ categoryId: 7, categoryName: "Bourbon", slug: "bourbon" }];
    expect(await pick(input)).toBeNull();
    expect(dbSelect).not.toHaveBeenCalled();
  });

  it("returns null, and loads nothing, when the label is not found", async () => {
    selectRows = [];
    expect(await pick({})).toBeNull();
    expect(loadLinks).not.toHaveBeenCalled();
  });

  it("returns the lists, the distillery options and the category for a found label", async () => {
    selectRows = [{ categoryId: 7, categoryName: "Bourbon", slug: "bourbon" }];
    const result = await pick({ field: "distillery" });
    expect(result).toEqual({
      links: {
        distilleries: [{ id: 5, label: "Old Dist", amount: "", inferred: false }],
        mashbills: [{ id: 8, label: "Old Mash", amount: "", distilleryId: null }],
        finishes: [{ id: 3, label: "Port", amount: "" }],
      },
      options: [{ value: 1, label: "D" }],
      fieldGroup: "whiskey",
      kind: "american",
      singleMalt: false,
      categoryName: "Bourbon",
      mashbillCategory: "bourbon",
    });
    expect(result).not.toHaveProperty("links.ingredients");
    expect(distilleryOptions).toHaveBeenCalledWith(42);
    expect(mashbillOptions).not.toHaveBeenCalled();
  });

  it("uses the mashbill options for the mashbill field", async () => {
    selectRows = [{ categoryId: 7, categoryName: "Bourbon", slug: "bourbon" }];
    const result = await pick({ field: "mashbill" });
    expect(result).toMatchObject({ options: [{ value: 2, label: "M" }] });
    expect(mashbillOptions).toHaveBeenCalledWith(42);
    expect(distilleryOptions).not.toHaveBeenCalled();
  });

  it("reports rye as the mashbill category", async () => {
    selectRows = [{ categoryId: 7, categoryName: "Rye", slug: "rye" }];
    expect(await pick({})).toMatchObject({ mashbillCategory: "rye", singleMalt: false });
  });

  it("reports a single malt as single malt, with no mashbill category", async () => {
    selectRows = [{ categoryId: 7, categoryName: "Single Malt", slug: "single-malt" }];
    expect(await pick({})).toMatchObject({ singleMalt: true, mashbillCategory: null });
  });
});

describe("saveLinkChoiceAction", () => {
  it.each([
    ["field msrp", { field: "msrp", rows: [{ id: 1 }] }],
    ["id 0", { id: 0, rows: [{ id: 1 }] }],
    ["id as a string", { id: "7", rows: [{ id: 1 }] }],
    ["rows not an array", { rows: "11" }],
    ["rows missing", { rows: undefined }],
  ])("refuses %s with 'did not make sense', saving nothing", async (_label, input) => {
    expect(await choose(input)).toEqual(BAD_REQUEST);
    expect(missingBelongsTo).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it.each([
    ["an empty list", []],
    ["no valid ids", [{ id: 0 }, { id: -1 }, { id: "11" }]],
  ])("says to choose a distillery for %s, saving nothing", async (_label, rows) => {
    expect(await choose({ field: "distillery", rows })).toEqual({ ok: false, error: "Choose a distillery." });
    expectNothingSaved();
  });

  it("says to choose a mashbill for an empty list on the mashbill field", async () => {
    expect(await choose({ field: "mashbill", rows: [] })).toEqual({ ok: false, error: "Choose a mashbill." });
    expectNothingSaved();
  });

  it("keeps only the first 50 rows", async () => {
    selectRows = Array.from({ length: 50 }, (_, i) => ({ id: i + 1 }));
    const rows = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, label: "", amount: "" }));
    const result = await choose({ rows });
    expect(result).toEqual({ ok: true, message: "Saved “Old Dist”." });
    const wanted = inArrayFn.mock.calls[0]![1] as number[];
    expect(wanted).toHaveLength(50);
    expect(bodyOfCall().distilleries).toHaveLength(50);
  });

  it("refuses ids the account does not own, saving nothing", async () => {
    selectRows = [{ id: 1 }];
    expect(await choose({ rows: [{ id: 1 }, { id: 2 }] })).toEqual(BAD_REQUEST);
    expectNothingSaved();
  });

  it("saves when every requested id is owned", async () => {
    selectRows = [{ id: 1 }, { id: 2 }];
    expect(await choose({ rows: [{ id: 1 }, { id: 2 }] })).toMatchObject({ ok: true });
    expect(patchLabelRow).toHaveBeenCalledTimes(1);
  });

  it("saves the distilleries sent, ids kept, with the loaded mashbills and finishes", async () => {
    selectRows = [{ id: 11 }, { id: 12 }];
    const result = await choose({
      name: "  Spaced   Name ",
      rows: [
        { id: 11, label: "A", amount: "" },
        { id: 12, label: "B", amount: "" },
      ],
    });
    expect(result).toEqual({ ok: true, message: "Saved “Spaced Name”." });
    expect(revalidatePath).toHaveBeenCalledWith("/housekeeping");
    const body = bodyOfCall();
    expect(body.distilleries.map((row) => row.id)).toEqual([11, 12]);
    expect(body.mashbills.map((row) => row.id)).toEqual([8]);
    expect(body.finishes.map((row) => row.id)).toEqual([3]);
  });

  it("replaces only the mashbills for the mashbill field", async () => {
    selectRows = [{ id: 21 }, { id: 22 }];
    await choose({
      field: "mashbill",
      rows: [
        { id: 21, label: "M1", amount: "", distilleryId: null },
        { id: 22, label: "M2", amount: "", distilleryId: null },
      ],
    });
    const body = bodyOfCall();
    expect(body.mashbills.map((row) => row.id)).toEqual([21, 22]);
    expect(body.distilleries.map((row) => row.id)).toEqual([5]);
    expect(body.finishes.map((row) => row.id)).toEqual([3]);
  });

  it("says the label is gone, saving nothing, when it is not the account's", async () => {
    missingBelongsTo.mockResolvedValue(false);
    selectRows = [{ id: 11 }];
    expect(await choose({ rows: [{ id: 11 }] })).toEqual(GONE);
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("says it was filled in since the page loaded, saving nothing, when the field is no longer lacking", async () => {
    stillLacking.mockResolvedValue(null);
    selectRows = [{ id: 11 }];
    const result = await choose({ rows: [{ id: 11 }] });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("filled in since this page loaded") });
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("says the label is being changed when another save holds its lock", async () => {
    selectRows = [{ id: 11 }];
    patchLabelRow.mockRejectedValue(new RecordBusy());
    expect(await choose({ rows: [{ id: 11 }] })).toEqual(BUSY);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns the generic error for a thrown save, without leaking the message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    selectRows = [{ id: 11 }];
    patchLabelRow.mockRejectedValue(new Error("connection refused to db.internal:5432"));
    const result = await choose({ rows: [{ id: 11 }] });
    expect(result).toEqual(GENERIC);
    expect(JSON.stringify(result)).not.toContain("db.internal");
    spy.mockRestore();
  });
});

describe("saveLinkChoiceAction rebuilds the rows it saves", () => {
  const saved = (key: "distilleries" | "mashbills") => (patchLabelRow.mock.calls[0]![2] as Record<string, Array<Record<string, unknown>>>)[key]!;

  it("keeps a mashbill's distillery only when it is one of the label's own, and a clean share, and drops everything else the row carried", async () => {
    selectRows = [{ id: 21 }, { id: 22 }];
    const result = await choose({
      field: "mashbill",
      rows: [
        { id: 21, distilleryId: 5, amount: "30", share: "99", mashbills: [{ id: 1 }], unfinished: true, label: "x", place: { city: "A", state: "B", country: "C" } },
        { id: 22, distilleryId: 999, amount: "abc" },
      ],
    });
    expect(result).toMatchObject({ ok: true });
    const rows = saved("mashbills");
    expect(rows).toEqual([
      { id: 21, amount: "30", distilleryId: 5, inferred: false },
      { id: 22, amount: "", distilleryId: null, inferred: false },
    ]);
  });

  it("keeps a mashbill row's Inferred mark", async () => {
    selectRows = [{ id: 21 }, { id: 22 }];
    await choose({ field: "mashbill", rows: [{ id: 21, inferred: true, amount: "50" }, { id: 22, inferred: false, amount: "50" }] });
    expect(saved("mashbills")).toEqual([
      { id: 21, amount: "50", distilleryId: null, inferred: true },
      { id: 22, amount: "50", distilleryId: null, inferred: false },
    ]);
  });

  it("saves an undisclosed place typed into the picker (a negative id and its place) as a choice, and refuses one with no place", async () => {
    selectRows = [];
    const placed = await choose({ rows: [{ id: -1, place: { city: "Bardstown", state: "KY", country: "USA" } }] });
    expect(placed).toMatchObject({ ok: true });
    expect(saved("distilleries")).toEqual([{ id: -1, amount: "", distilleryId: null, inferred: false, place: { city: "Bardstown", state: "KY", country: "USA" } }]);
    patchLabelRow.mockClear();
    expect(await choose({ rows: [{ id: -1 }] })).toEqual({ ok: false, error: "Choose a distillery." });
    // A place with every field empty is not a place.
    expect(await choose({ rows: [{ id: -1, place: { city: "", state: "", country: "" } }] })).toEqual({ ok: false, error: "That request did not make sense. Reload the page and try again." });
    expect(patchLabelRow).not.toHaveBeenCalled();
    expect(patchLabelRow).not.toHaveBeenCalled();
  });

  it("refuses a negative id on the mashbill list, drops duplicate ids, and keeps the Inferred tick", async () => {
    selectRows = [{ id: 21 }];
    expect(await choose({ field: "mashbill", rows: [{ id: -3, place: { city: "A", state: "B", country: "C" } }] })).toMatchObject({ ok: false });
    expect(patchLabelRow).not.toHaveBeenCalled();
    selectRows = [{ id: 11 }];
    await choose({ rows: [{ id: 11, inferred: true, amount: "50" }, { id: 11, amount: "10" }] });
    expect(saved("distilleries")).toEqual([{ id: 11, amount: "50", distilleryId: null, inferred: true }]);
  });
});

describe("an undisclosed place from the picker", () => {
  const saved = () => (patchLabelRow.mock.calls[0]![2] as Record<string, Array<Record<string, unknown>>>).distilleries![0]!;

  it.each([
    ["a state alone, the city left empty", { city: "", state: "Kentucky", country: "USA" }],
    ["a country alone", { city: "", state: "", country: "Scotland" }],
    ["a city with no state", { city: "Lawrenceburg", state: "", country: "USA" }],
  ])("is saved with %s", async (_label, place) => {
    selectRows = [];
    expect(await choose({ rows: [{ id: -1, place }] })).toMatchObject({ ok: true });
    expect(saved().place).toEqual(place);
  });

  it("refuses a field that is not text or is too long", async () => {
    selectRows = [];
    expect(await choose({ rows: [{ id: -1, place: { city: 5, state: "KY", country: "USA" } }] })).toMatchObject({ ok: false });
    expect(await choose({ rows: [{ id: -1, place: { city: "x".repeat(81), state: "KY", country: "USA" } }] })).toMatchObject({ ok: false });
    expect(patchLabelRow).not.toHaveBeenCalled();
  });
});
