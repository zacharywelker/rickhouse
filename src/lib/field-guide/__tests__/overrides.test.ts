import { describe, expect, it } from "vitest";
import { differsFromInherited, overriddenFacts } from "../overrides";

describe("differsFromInherited", () => {
  it("is false when the bottle has no value", () => {
    expect(differsFromInherited({ bottle: null, inherited: "112" })).toBe(false);
  });

  it("treats numerically equal values as the same", () => {
    expect(differsFromInherited({ bottle: "112.0", inherited: "112" })).toBe(false);
  });

  it("flags a numeric difference", () => {
    expect(differsFromInherited({ bottle: 112.3, inherited: 110.9 })).toBe(true);
  });

  it("flags a bottle value where the inherited value is missing", () => {
    expect(differsFromInherited({ bottle: "4417", inherited: null })).toBe(true);
  });

  it("ignores case and surrounding whitespace in text", () => {
    expect(differsFromInherited({ bottle: " Binny's ", inherited: "binny's" })).toBe(false);
  });
});

describe("overriddenFacts", () => {
  it("returns only the facts whose bottle value differs", () => {
    expect(
      overriddenFacts({
        proof: { bottle: 112, inherited: 110.9 },
        size: { bottle: 750, inherited: 750 },
      }),
    ).toEqual(new Set(["proof"]));
  });
});
