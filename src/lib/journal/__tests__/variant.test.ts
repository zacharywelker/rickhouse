import { describe, expect, it } from "vitest";
import type { Provenance } from "@/lib/provenance";
import type { TastingRow } from "@/lib/tastings";
import { variantLabel } from "../variant";

const standard: Provenance = {
  singleBarrel: false,
  privateSelection: false,
  pickName: null,
  pickedBy: null,
  barrelNumber: null,
  vintage: null,
  batch: null,
  releaseYear: null,
};

describe("variantLabel", () => {
  it("labels a pour without a bottle as Elsewhere", () => {
    expect(variantLabel({ bottleId: null, provenance: null })).toBe("Elsewhere");
  });

  it("labels a deleted bottle as Elsewhere even with owned source and provenance", () => {
    const row: Pick<TastingRow, "bottleId" | "provenance" | "source"> = {
      bottleId: null,
      source: "owned",
      provenance: { ...standard, pickedBy: "Binny's" },
    };
    expect(variantLabel(row)).toBe("Elsewhere");
  });

  it("labels a bottle with null provenance as Standard", () => {
    expect(variantLabel({ bottleId: 1, provenance: null })).toBe("Standard");
  });

  it.each<[string, Partial<Provenance>, string]>([
    ["picker and barrel without redundant flags", {
      pickedBy: "Binny's", barrelNumber: "12", singleBarrel: true, privateSelection: true,
    }, "Binny's pick · Barrel 12"],
    ["private selection alone", { privateSelection: true }, "Private selection"],
    ["single barrel alone", { singleBarrel: true }, "Single barrel"],
    ["barrel number alone", { barrelNumber: "12" }, "Barrel 12"],
    ["vintage name alone", { vintage: "2024-01" }, "2024-01"],
    ["vintage without leading digits", { vintage: "Spring release" }, "Spring release"],
    ["release year alone", { releaseYear: 2024 }, "2024"],
    ["vintage and distinct release year", { vintage: "Spring", releaseYear: 2024 }, "Spring · 2024"],
    ["at most two kept parts", {
      pickedBy: "Binny's", barrelNumber: "12", vintage: "2024-01", releaseYear: 2025,
    }, "Binny's pick · Barrel 12"],
    ["pick name fallback", { pickName: "Honey barrel" }, "“Honey barrel”"],
    ["batch fallback", { batch: "B12" }, "Batch B12"],
    ["kept part before fallback tags", { pickName: "Honey barrel", barrelNumber: "12" }, "Barrel 12"],
  ])("shows %s", (_behavior, provenance, expected) => {
    expect(variantLabel({ bottleId: 1, provenance: { ...standard, ...provenance } })).toBe(expected);
  });
});
