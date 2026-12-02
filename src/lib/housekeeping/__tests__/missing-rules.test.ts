import { describe, expect, it } from "vitest";
import { MISSING_TABS, MISSING_TAB_LABELS, MISSING_FIELD_LABELS, defaultFieldOf, fieldsOf, missingKey, missingScope, parseMissing, registryKind } from "@/lib/housekeeping/missing-rules";

import { pageHref, parsePageState } from "@/lib/housekeeping/page-state";

const defaults = { missingTab: "distilleries", missingField: "location", missingOffset: 0, missingPer: 8 };

describe("parseMissing", () => {
  it("defaults missing parameters", () => {
    expect(parseMissing({})).toEqual(defaults);
  });

  it.each([
    ["distilleries", "registry"],
    ["finishes", "type"],
    ["stores", "location"],
    ["labels", "msrp"], ["labels", "proof"], ["labels", "age"],
    ["labels", "mashbill"], ["labels", "distillery"],
    ["bottles", "price"], ["bottles", "store"], ["bottles", "date"],
  ])("parses a fully set address for %s", (mt, mf) => {
    expect(parseMissing({ mt, mf, mo: "17", mp: "24" })).toEqual({ missingTab: mt, missingField: mf, missingOffset: 17, missingPer: 24 });
  });

  it.each([
    ["finishes", "location", "type"],
    ["finishes", "registry", "type"],
    ["stores", "registry", "location"],
    ["distilleries", "type", "location"],
    ["labels", "store", "msrp"],
    ["bottles", "age", "price"],
    ["bottles", "mashbill", "price"],
  ])("rejects %s field %s", (mt, mf, missingField) => {
    expect(parseMissing({ mt, mf })).toEqual({ ...defaults, missingTab: mt, missingField });
  });

  it("keeps registry with a missing or unknown tab", () => {
    expect(parseMissing({ mf: "registry" })).toEqual({ ...defaults, missingField: "registry" });
    expect(parseMissing({ mt: "unknown", mf: "registry" })).toEqual({ ...defaults, missingField: "registry" });
  });

  it.each([
    ["distilleries", "location"], ["finishes", "type"], ["stores", "location"],
    ["labels", "msrp"], ["bottles", "price"],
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
  it("keeps the tab order and display labels", () => {
    expect(MISSING_TABS).toEqual(["distilleries", "finishes", "stores", "labels", "bottles"]);
    expect(MISSING_TAB_LABELS.labels).toBe("Labels");
    expect(MISSING_TAB_LABELS.bottles).toBe("Bottles");
    expect(MISSING_FIELD_LABELS).toMatchObject({
      msrp: "MSRP", proof: "Proof / ABV", age: "Age", mashbill: "Mashbill", distillery: "Distillery",
      price: "Price paid", store: "Store", date: "Date acquired",
    });
  });

  it.each([
    ["distilleries", ["location", "registry"]],
    ["finishes", ["type"]],
    ["stores", ["location"]],
    ["labels", ["msrp", "proof", "age", "mashbill", "distillery"]],
    ["bottles", ["price", "store", "date"]],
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

describe("new missing tabs", () => {
  it.each([
    ["labels", "msrp"], ["labels", "proof"], ["labels", "age"],
    ["labels", "mashbill"], ["labels", "distillery"],
    ["bottles", "price"], ["bottles", "store"], ["bottles", "date"],
  ] as const)("round-trips %s:%s through pageHref", (missingTab, missingField) => {
    const state = { ...parsePageState({}), missingTab, missingField };
    const fieldParam = missingField === defaultFieldOf(missingTab) ? "" : `&mf=${missingField}`;
    const href = pageHref(state);
    expect(href).toBe(`/housekeeping?tab=labels&per=8&mt=${missingTab}${fieldParam}`);
    expect(parsePageState(Object.fromEntries(new URLSearchParams(href.split("?")[1])))).toEqual(state);
    expect(missingScope(missingTab, missingField)).toBe(`missing:${missingTab}:${missingField}`);
    expect(missingKey(missingTab, missingField)).toBe(`${missingTab}:${missingField}`);
  });
});
