import { expect, it } from "vitest";
import { assignmentLabel, choiceOf, FAMILIES, parseChoice, readAssignment, UNKNOWN } from "../catalog";

it("round-trips every family and style as a form choice", () => {
  for (const family of FAMILIES) {
    const assignment = { family: family.key, style: null };
    expect(parseChoice(choiceOf(assignment))).toEqual(assignment);
    for (const style of family.styles) {
      const assignment = { family: family.key, style: style.key };
      expect(parseChoice(choiceOf(assignment))).toEqual(assignment);
    }
  }
});

it("uses an empty value for Automatic and rejects invalid choices", () => {
  expect(choiceOf(UNKNOWN)).toBe("");
  expect(parseChoice("")).toBeNull();
  expect(parseChoice("wheated-bourbon/high-rye")).toBeUndefined();
  expect(parseChoice("unknown")).toBeUndefined();
  expect(parseChoice("nope")).toBeUndefined();
  expect(parseChoice("wheated-bourbon/")).toBeUndefined();
  expect(parseChoice("wheated-bourbon/medium-wheat/extra")).toBeUndefined();
});

it("reads stored assignments and falls back to Unknown for invalid keys", () => {
  expect(readAssignment("wheated-bourbon", null)).toEqual({ family: "wheated-bourbon", style: null });
  expect(readAssignment("wheated-bourbon", "medium-wheat")).toEqual({ family: "wheated-bourbon", style: "medium-wheat" });
  expect(readAssignment(null, null)).toEqual(UNKNOWN);
  expect(readAssignment("nope", null)).toEqual(UNKNOWN);
  expect(readAssignment("wheated-bourbon", "high-rye")).toEqual(UNKNOWN);
});

it("labels each style with its family", () => {
  expect(assignmentLabel({ family: "rye-whiskey", style: "high-rye-whiskey" })).toBe("Rye Whiskey · High-rye");
  expect(assignmentLabel({ family: "rye-recipe-bourbon", style: "high-rye" })).toBe("Rye-recipe Bourbon · High rye");
  expect(assignmentLabel({ family: "wheated-bourbon", style: null })).toBe("Wheated Bourbon");
  expect(assignmentLabel(UNKNOWN)).toBe("Unknown");
});
