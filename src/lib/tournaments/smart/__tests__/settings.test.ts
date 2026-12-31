import { describe, expect, it } from "vitest";
import {
  DEFAULT_SMART_SETTINGS,
  isDefaultSettings,
  normalizeSettings,
} from "../settings";

describe("DEFAULT_SMART_SETTINGS", () => {
  it("has the group-first and pull defaults", () => {
    expect(DEFAULT_SMART_SETTINGS).toEqual({
      type: true,
      fin: true,
      dgrp: false,
      mgrp: false,
      brand: 6,
      dist: 3,
      tok: 3,
      mash: 5,
      bond: 3,
      age: 2,
      price: 1,
    });
  });
});

describe("normalizeSettings", () => {
  it.each([null, "x", undefined, []])("returns defaults for %j", (raw) => {
    expect(normalizeSettings(raw)).toEqual(DEFAULT_SMART_SETTINGS);
  });

  it("clamps pulls to whole numbers 0..10 and defaults non-numbers", () => {
    const s = normalizeSettings({
      brand: -3,
      dist: 11,
      tok: 4.6,
      mash: "x",
      bond: NaN,
      age: 7,
      price: Infinity,
    });
    expect(s.brand).toBe(0);
    expect(s.dist).toBe(10);
    expect(s.tok).toBe(5);
    expect(s.mash).toBe(5);
    expect(s.bond).toBe(3);
    expect(s.age).toBe(7);
    expect(s.price).toBe(1);
  });

  it("falls back per-field for booleans and drops unknown keys", () => {
    const s = normalizeSettings({ type: "yes", fin: false, extra: 1 });
    expect(s.type).toBe(true);
    expect(s.fin).toBe(false);
    expect(Object.keys(s)).not.toContain("extra");
  });
});

describe("isDefaultSettings", () => {
  it("is true for the defaults and false once a pull changes", () => {
    expect(isDefaultSettings(DEFAULT_SMART_SETTINGS)).toBe(true);
    expect(isDefaultSettings({ ...DEFAULT_SMART_SETTINGS, brand: 5 })).toBe(false);
  });
});
