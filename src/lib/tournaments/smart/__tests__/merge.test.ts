import { describe, expect, it } from "vitest";
import { mergeLocked, type Slot } from "../merge";

describe("mergeLocked", () => {
  it("keeps locked slots in place and fills unlocked ones with fresh flights in order", () => {
    const prior: Slot[] = [
      { ids: [1, 2], locked: true },
      { ids: [3, 4], locked: false },
      { ids: [5, 6], locked: true },
    ];
    expect(mergeLocked(prior, [[7, 8]])).toEqual([
      { ids: [1, 2], locked: true },
      { ids: [7, 8], locked: false },
      { ids: [5, 6], locked: true },
    ]);
  });

  it("appends extra fresh flights after the last prior slot, unlocked", () => {
    const prior: Slot[] = [{ ids: [1, 2], locked: false }];
    expect(mergeLocked(prior, [[3, 4], [5, 6], [7, 8]])).toEqual([
      { ids: [3, 4], locked: false },
      { ids: [5, 6], locked: false },
      { ids: [7, 8], locked: false },
    ]);
  });

  it("with no fresh flights drops every unlocked slot and keeps the locked ones in order", () => {
    const prior: Slot[] = [
      { ids: [1, 2], locked: true },
      { ids: [3, 4], locked: false },
      { ids: [5, 6], locked: true },
      { ids: [7, 8], locked: false },
    ];
    expect(mergeLocked(prior, [])).toEqual([
      { ids: [1, 2], locked: true },
      { ids: [5, 6], locked: true },
    ]);
  });

  it("with an empty prior gives the fresh flights, all unlocked", () => {
    expect(mergeLocked([], [[1, 2], [3, 4]])).toEqual([
      { ids: [1, 2], locked: false },
      { ids: [3, 4], locked: false },
    ]);
  });

  it("does not mutate the inputs", () => {
    const prior: Slot[] = [
      { ids: [1, 2], locked: true },
      { ids: [3, 4], locked: false },
    ];
    const fresh: number[][] = [[5, 6], [7, 8]];
    const priorCopy = structuredClone(prior);
    const freshCopy = structuredClone(fresh);
    mergeLocked(prior, fresh);
    expect(prior).toEqual(priorCopy);
    expect(fresh).toEqual(freshCopy);
  });

  it("copies fresh ids so mutating the result does not change the input", () => {
    const fresh: number[][] = [[5, 6]];
    const result = mergeLocked([{ ids: [1, 2], locked: false }], fresh);
    result[0]?.ids.push(99);
    expect(fresh[0]).toEqual([5, 6]);
  });
});
