import { describe, expect, it } from "vitest";
import { blankComposer, bottleChanges, bottleFields, editKey, hasDraft, hasEntered, markSealedFields, moveDial, origOf, toSave, type ComposerState } from "../composer-state";

const sealed = origOf({ id: 1, variant: "Standard", fillPct: 100, isOpen: false, dateOpened: null, thumbPath: null, thumbIsCutout: null });
const open = origOf({ id: 2, variant: "Standard", fillPct: 60, isOpen: true, dateOpened: "2026-11-01", thumbPath: null, thumbIsCutout: null });
const start = (orig: typeof open): ComposerState => ({ ...blankComposer("2026-12-06"), labelId: 9, bottleId: 1, chosen: true, source: "owned", ...bottleFields(orig) });
const apply = (state: ComposerState, patch: Partial<ComposerState>): ComposerState => ({ ...state, ...patch });

describe("bottleChanges", () => {
  it("sends nothing for a bottle nobody touched", () => {
    expect(bottleChanges(start(sealed), sealed)).toBeNull();
    expect(bottleChanges(start(open), open)).toBeNull();
    expect(toSave(start(open), open).bottle).toBeNull();
  });

  it("moving the dial on a sealed bottle opens it, stamps today and sends the level", () => {
    const state = apply(start(sealed), moveDial(start(sealed), sealed, 50, "2026-12-06"));
    expect(state).toMatchObject({ sealed: false, fillPct: 50, openedOn: "2026-12-06" });
    expect(bottleChanges(state, sealed)).toEqual({ fillPct: 50, dateOpened: "2026-12-06" });
  });

  it("moving the dial on an open bottle changes only the level, even with no opened date", () => {
    const unknown = origOf({ id: 2, variant: "Standard", fillPct: 60, isOpen: true, dateOpened: null, thumbPath: null, thumbIsCutout: null });
    const state = apply(start(unknown), moveDial(start(unknown), unknown, 25, "2026-12-06"));
    expect(bottleChanges(state, unknown)).toEqual({ fillPct: 25 });
  });

  it("Date unknown clears the date only when there was one", () => {
    expect(bottleChanges(apply(start(open), { openedOn: "", openedTouched: true }), open)).toEqual({ dateOpened: null });
    const unknown = origOf({ id: 2, variant: "Standard", fillPct: 60, isOpen: true, dateOpened: null, thumbPath: null, thumbIsCutout: null });
    expect(bottleChanges(apply(start(unknown), { openedTouched: true }), unknown)).toBeNull();
  });

  it("Mark sealed sends only the seal; Reset puts everything back", () => {
    const state = apply(start(open), markSealedFields());
    expect(bottleChanges(state, open)).toEqual({ markSealed: true });
    expect(bottleChanges(apply(state, bottleFields(open)), open)).toBeNull();
  });

  it("Mark it finished needs an empty, open dial", () => {
    const empty = apply(start(open), moveDial(start(open), open, 0, "2026-12-06"));
    expect(bottleChanges(apply(empty, { finished: true }), open)).toEqual({ fillPct: 0, markFinished: true });
    const back = apply(empty, { finished: true, ...moveDial(apply(empty, { finished: true }), open, 25, "2026-12-06") });
    expect(bottleChanges(back, open)).toEqual({ fillPct: 25 });
  });

  it("Elsewhere sends no bottle, and a saved id makes the next Save an update", () => {
    const state = { ...start(open), bottleId: null, source: "sample" as const, place: " Bar ", savedId: 44 };
    expect(toSave(state, null)).toMatchObject({ editId: 44, bottleId: null, source: "sample", tastedAt: "Bar", bottle: null });
  });

  it("a half-saved pour keeps its saved id when the bottle changes, so the next Save moves that tasting", () => {
    const state = { ...start(open), savedId: 44 };
    const other = { ...state, bottleId: 9, ...bottleFields(sealed) };
    expect(toSave(other, sealed)).toMatchObject({ editId: 44, bottleId: 9, source: "owned" });
    expect(toSave({ ...other, bottleId: null, source: "bar" as const }, null)).toMatchObject({ editId: 44, bottleId: null, source: "bar" });
  });

  it("a sealed bottle stays sealed at Full: End changes nothing, and Date unknown sends nothing", () => {
    const state = apply(start(sealed), moveDial(start(sealed), sealed, 100, "2026-12-06"));
    expect(state).toMatchObject({ sealed: true, fillPct: 100, fillTouched: false });
    expect(toSave(state, sealed).bottle).toBeNull();
  });

  it("a sealed bottle opens only below Full, and back at Full it is sealed again with nothing to write", () => {
    const opened = apply(start(sealed), moveDial(start(sealed), sealed, 95, "2026-12-06"));
    expect(opened).toMatchObject({ sealed: false, fillPct: 95, openedOn: "2026-12-06" });
    const back = apply(opened, moveDial(opened, sealed, 100, "2026-12-06"));
    expect(back).toMatchObject({ sealed: true, openedOn: "" });
    expect(toSave(back, sealed).bottle).toBeNull();
  });
});

describe("hasDraft", () => {
  it("is false for a blank writing area and true once there is anything to lose", () => {
    const blank = blankComposer("2026-12-06");
    expect(hasDraft(blank)).toBe(false);
    for (const patch of [{ labelId: 3 }, { rating: 0 }, { tags: ["a/b"] }, { nose: "x" }, { overall: "y" }, { place: " Dave's " }, { savedId: 5 }] satisfies Partial<ComposerState>[]) {
      expect(hasDraft({ ...blank, ...patch }), JSON.stringify(patch)).toBe(true);
    }
    expect(hasDraft({ ...blank, place: "  " })).toBe(false);
  });
});

describe("hasEntered", () => {
  it("ignores choosing the label and bottle, and counts anything written, rated or touched", () => {
    const blank = blankComposer("2026-12-06");
    expect(hasEntered(blank)).toBe(false);
    expect(hasEntered({ ...blank, labelId: 3, chosen: true, bottleId: 2, labelName: "X" })).toBe(false);
    expect(hasEntered({ ...blank, place: "  ", nose: " \n", overall: "  " })).toBe(false);
    for (const patch of [{ rating: 0 }, { tags: ["a/b"] }, { nose: "x" }, { place: "Dave's" }, { fillTouched: true }, { openedTouched: true }, { sealedMark: true }, { finished: true }, { savedId: 5 }] satisfies Partial<ComposerState>[]) {
      expect(hasEntered({ ...blank, labelId: 3, ...patch }), JSON.stringify(patch)).toBe(true);
    }
  });
});

describe("hasEntered: date and source", () => {
  const elsewhere = { ...blankComposer("2026-12-06"), labelId: 3, chosen: true, bottleId: null, source: "bar" as const };
  it("counts an explicitly changed date, not the default", () => {
    expect(hasEntered(elsewhere, false)).toBe(false);
    expect(hasEntered(elsewhere, true)).toBe(true);
  });
  it("counts an Elsewhere source other than bar, and ignores the source of an owned bottle", () => {
    expect(hasEntered({ ...elsewhere, source: "sample" })).toBe(true);
    expect(hasEntered({ ...elsewhere, source: "bar" })).toBe(false);
    expect(hasEntered({ ...elsewhere, bottleId: 2, source: "owned" })).toBe(false);
  });
});

describe("editKey", () => {
  it("changes with anything the person can change in an edit, and not with the label's own fields", () => {
    const loaded = { ...start(open), editId: 7, nose: "a" };
    const key = editKey(loaded);
    expect(editKey({ ...loaded })).toBe(key);
    for (const patch of [{ nose: "b" }, { rating: 7 }, { tags: ["x/y"] }, { bottleId: 2 }, { place: "p" }, { date: "2026-12-01" }, ...[moveDial(loaded, open, 20, "2026-12-06")]] satisfies Partial<ComposerState>[]) {
      expect(editKey({ ...loaded, ...patch }), JSON.stringify(patch)).not.toBe(key);
    }
  });
});
