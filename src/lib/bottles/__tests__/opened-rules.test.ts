import { describe, expect, it } from "vitest";
import { openedUpdate, type OpenedState, settleEditedBottleOpen, settleNewBottleOpen, untickOpened } from "../opened-rules";

const TODAY = "2026-10-08";
const open: OpenedState = { isOpen: true, dateOpened: "2026-09-14", dateKilled: null, status: "open", fillPct: 60 };
const sealed: OpenedState = { isOpen: false, dateOpened: null, dateKilled: null, status: "owned", fillPct: 100 };

describe("setting Opened", () => {
  it("opens a sealed bottle and promotes owned to open", () => {
    expect(openedUpdate(sealed, "2026-09-14", undefined, TODAY)).toEqual({
      ok: true,
      set: { dateOpened: "2026-09-14", isOpen: true, status: "open" },
    });
  });

  it("only changes the date of a bottle that is already open", () => {
    expect(openedUpdate(open, "2026-09-01", undefined, TODAY)).toEqual({
      ok: true,
      set: { dateOpened: "2026-09-01", isOpen: true },
    });
  });

  it("leaves a status other than owned alone", () => {
    const r = openedUpdate({ ...sealed, status: "wishlist" }, "2026-09-14", undefined, TODAY);
    expect(r).toEqual({ ok: true, set: { dateOpened: "2026-09-14", isOpen: true } });
  });

  it.each([
    ["a date in the future", "2026-10-09", "That date is in the future."],
    ["something that is not a date", "last week", "That is not a real date."],
    ["an impossible date", "2026-02-31", "That is not a real date."],
  ])("refuses %s", (_name, value, message) => {
    expect(openedUpdate(sealed, value, undefined, TODAY)).toEqual({ ok: false, code: "invalid", message });
  });

  it("refuses an opened date after the bottle was killed", () => {
    const killed: OpenedState = { ...open, status: "killed", fillPct: 0, dateKilled: "2026-09-20" };
    const r = openedUpdate(killed, "2026-09-25", undefined, TODAY);
    expect(r).toMatchObject({ ok: false, code: "invalid" });
  });
});

describe("clearing Opened on an open bottle", () => {
  it("asks which, rather than choosing", () => {
    expect(openedUpdate(open, null, undefined, TODAY)).toMatchObject({ ok: false, code: "opened_cleared" });
  });

  it("keep_open drops the date and nothing else", () => {
    expect(openedUpdate(open, null, "keep_open", TODAY)).toEqual({ ok: true, set: { dateOpened: null } });
  });

  it("seal drops the date, closes the bottle, sets the level to full and demotes open to owned", () => {
    expect(openedUpdate(open, null, "seal", TODAY)).toEqual({
      ok: true,
      set: { dateOpened: null, isOpen: false, fillPct: 100, status: "owned" },
    });
  });

  it("seal keeps a status that is not open", () => {
    const r = openedUpdate({ ...open, status: "owned" }, null, "seal", TODAY);
    expect(r).toEqual({ ok: true, set: { dateOpened: null, isOpen: false, fillPct: 100 } });
  });

  it.each(["killed", "sold", "traded", "sampled"])("will not seal a bottle that is %s", (status) => {
    expect(openedUpdate({ ...open, status, fillPct: 0 }, null, "seal", TODAY)).toMatchObject({ ok: false, code: "invalid" });
  });

  it("still lets a finished bottle keep its state and lose the date", () => {
    expect(openedUpdate({ ...open, status: "killed", fillPct: 0 }, null, "keep_open", TODAY)).toEqual({ ok: true, set: { dateOpened: null } });
  });
});

describe("clearing Opened on a bottle that is not open", () => {
  it("does nothing when there is no date", () => {
    expect(openedUpdate(sealed, null, undefined, TODAY)).toEqual({ ok: true, set: {} });
  });

  it("drops a stale date left by a resealed bottle, without asking", () => {
    expect(openedUpdate({ ...sealed, dateOpened: "2026-09-14" }, null, undefined, TODAY)).toEqual({ ok: true, set: { dateOpened: null } });
  });
});

describe("untickOpened", () => {
  it("seals a full bottle at once: nothing is lost", () => {
    expect(untickOpened(100)).toBe("seal");
  });

  it("asks first when the bottle is under full, since sealing puts the level back to full", () => {
    expect(untickOpened(99)).toBe("ask");
    expect(untickOpened(60)).toBe("ask");
    expect(untickOpened(0)).toBe("ask");
  });
});

describe("clearing Opened on a bottle that reads as open without the flag", () => {
  it.each([
    ["status open", { ...sealed, status: "open" }],
    ["a level under full", { ...sealed, fillPct: 60 }],
  ])("asks first, and seals it for real, when it has %s", (_name, state) => {
    const current = { ...state, dateOpened: "2026-09-14" };
    expect(openedUpdate(current, null, undefined, TODAY)).toMatchObject({ ok: false, code: "opened_cleared" });
    expect(openedUpdate(current, null, "seal", TODAY)).toEqual({
      ok: true,
      set: { dateOpened: null, isOpen: false, fillPct: 100, ...(state.status === "open" ? { status: "owned" } : {}) },
    });
  });

  it("still only drops the date of a finished bottle", () => {
    const killed: OpenedState = { ...sealed, status: "killed", fillPct: 0, dateOpened: "2026-09-14" };
    expect(openedUpdate(killed, null, undefined, TODAY)).toEqual({ ok: true, set: { dateOpened: null } });
  });
});

describe("settleNewBottleOpen", () => {
  const base = { isOpen: false, fillPct: 100, status: "owned", dateOpened: null as string | null };

  it("leaves a full, unticked bottle sealed", () => {
    expect(settleNewBottleOpen(base, TODAY)).toEqual(base);
  });

  it("opens a ticked bottle: stamps today and promotes owned to open", () => {
    expect(settleNewBottleOpen({ ...base, isOpen: true }, TODAY)).toEqual({ isOpen: true, fillPct: 100, status: "open", dateOpened: TODAY });
  });

  it("opens a bottle under full even if the tick is off", () => {
    expect(settleNewBottleOpen({ ...base, fillPct: 40 }, TODAY)).toMatchObject({ isOpen: true, status: "open", dateOpened: TODAY });
  });

  it("keeps an opened date that was given, and a status that is not owned", () => {
    expect(settleNewBottleOpen({ ...base, isOpen: true, status: "sampled", dateOpened: "2026-06-01" }, TODAY)).toMatchObject({
      status: "sampled",
      dateOpened: "2026-06-01",
    });
  });
});

describe("settleEditedBottleOpen", () => {
  it("opening an owned bottle stamps today and sets status open", () => {
    expect(settleEditedBottleOpen(sealed, { ...sealed, isOpen: true }, TODAY)).toEqual({
      ...sealed, isOpen: true, status: "open", dateOpened: TODAY,
    });
  });

  it("a fill under 100 opens the bottle", () => {
    expect(settleEditedBottleOpen(sealed, { ...sealed, fillPct: 40 }, TODAY)).toEqual({
      ...sealed, isOpen: true, fillPct: 40, status: "open", dateOpened: TODAY,
    });
  });

  it("unticking Opened reseals to 100 and keeps the date opened", () => {
    expect(settleEditedBottleOpen(open, { ...open, isOpen: false, dateOpened: null }, TODAY)).toEqual({
      ...open, isOpen: false, fillPct: 100, status: "owned",
    });
  });

  it("a bottle already opened keeps its original date", () => {
    expect(settleEditedBottleOpen(open, { ...open, fillPct: 30, dateOpened: null }, TODAY)).toEqual({
      ...open, fillPct: 30,
    });
    const withoutDate = { ...open, dateOpened: null };
    expect(settleEditedBottleOpen(withoutDate, { ...withoutDate, fillPct: 30 }, TODAY)).toEqual({
      ...withoutDate, fillPct: 30,
    });
  });

  it("a date typed for an open bottle replaces its stored date", () => {
    expect(settleEditedBottleOpen(open, { ...open, dateOpened: "2026-09-20" }, TODAY)).toEqual({
      ...open, dateOpened: "2026-09-20",
    });
  });

  it("a killed or sold status is never changed by the gauge", () => {
    for (const status of ["killed", "sold"]) {
      const previous = { ...sealed, status };
      expect(settleEditedBottleOpen(previous, { ...previous, fillPct: 40 }, TODAY)).toMatchObject({ status });
    }
  });
});
