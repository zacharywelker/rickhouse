import { describe, expect, it } from "vitest";
import { defaultFieldOf, fieldsOf, parseMissing, registryKind } from "@/lib/housekeeping/missing-rules";

const defaults = { missingTab: "distilleries", missingField: "location", missingOffset: 0, missingPer: 8 };

describe("parseMissing", () => {
  it("defaults missing parameters", () => {
    expect(parseMissing({})).toEqual(defaults);
  });

  it.each([
    ["distilleries", "registry"],
    ["finishes", "type"],
    ["stores", "location"],
  ])("parses a fully set address for %s", (mt, mf) => {
    expect(parseMissing({ mt, mf, mo: "17", mp: "24" })).toEqual({ missingTab: mt, missingField: mf, missingOffset: 17, missingPer: 24 });
  });

  it.each([
    ["finishes", "location", "type"],
    ["finishes", "registry", "type"],
    ["stores", "registry", "location"],
    ["distilleries", "type", "location"],
  ])("rejects %s field %s", (mt, mf, missingField) => {
    expect(parseMissing({ mt, mf })).toEqual({ ...defaults, missingTab: mt, missingField });
  });

  it("keeps registry with a missing or unknown tab", () => {
    expect(parseMissing({ mf: "registry" })).toEqual({ ...defaults, missingField: "registry" });
    expect(parseMissing({ mt: "unknown", mf: "registry" })).toEqual({ ...defaults, missingField: "registry" });
  });

  it.each([
    ["distilleries", "location"], ["finishes", "type"], ["stores", "location"],
  ])("uses the first field of %s when absent or invalid", (mt, missingField) => {
    expect(parseMissing({ mt })).toEqual({ ...defaults, missingTab: mt, missingField });
    expect(parseMissing({ mt, mf: "unknown" })).toEqual({ ...defaults, missingTab: mt, missingField });
  });

  it("takes the first array entry for every parameter", () => {
    expect(parseMissing({ mt: ["finishes", "stores"], mf: ["type", "location"], mo: ["5", "0"], mp: ["12", "8"] })).toEqual({ missingTab: "finishes", missingField: "type", missingOffset: 5, missingPer: 12 });
  });

  it("defaults invalid first entries and empty arrays without using later entries", () => {
    expect(parseMissing({ mt: ["unknown", "finishes"], mf: ["unknown", "registry"], mo: ["-1", "5"], mp: ["7", "12"] })).toEqual(defaults);
    expect(parseMissing({ mt: [], mf: [], mo: [], mp: [] })).toEqual(defaults);
  });

  it.each(["-1", "abc", "2.5", "9007199254740992", "Infinity", "3junk"])("defaults invalid offset %s", (mo) => {
    expect(parseMissing({ mo })).toEqual(defaults);
  });

  it.each(["0", "17", String(Number.MAX_SAFE_INTEGER)])("accepts safe offset %s", (mo) => {
    expect(parseMissing({ mo })).toEqual({ ...defaults, missingOffset: Number(mo) });
  });

  it.each([8, 12, 24, 48])("accepts page size %i", (missingPer) => {
    expect(parseMissing({ mp: String(missingPer) })).toEqual({ ...defaults, missingPer });
  });

  it.each(["7", "abc", "Infinity"])("defaults invalid page size %s", (mp) => {
    expect(parseMissing({ mp })).toEqual(defaults);
  });
});

describe("tab fields", () => {
  it.each([
    ["distilleries", ["location", "registry"]],
    ["finishes", ["type"]],
    ["stores", ["location"]],
  ] as const)("provides the fields and default for %s", (tab, fields) => {
    expect(fieldsOf(tab)).toEqual(fields);
    expect(defaultFieldOf(tab)).toBe(fields[0]);
  });
});

describe("registryKind", () => {
  it.each([
    ["USA", "DSP"], ["usa", "DSP"], ["US", "DSP"], ["U.S.A.", "DSP"],
    ["United States", "DSP"], [" united states of america ", "DSP"],
    ["Mexico", "NOM"], ["mexico", "NOM"], ["MX", "NOM"], ["mx", "NOM"], [" México ", "NOM"],
    ["Scotland", null], [null, null], [undefined, null], ["", null], ["   ", null],
  ] as const)("maps %s to %s", (country, expected) => {
    expect(registryKind(country)).toBe(expected);
  });
});
