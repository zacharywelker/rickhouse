import { describe, expect, it } from "vitest";
import { resolveAgeText, type AgeSources } from "../list-age";

const base: AgeSources = { group: "whiskey", statement: null, years: null, months: null, days: null, source: "entered", ranged: null };
const age = (over: Partial<AgeSources>) => resolveAgeText({ ...base, ...over });

describe("resolveAgeText: what the Details age fact reads", () => {
  it("is the years (or years range) when only years are recorded", () => {
    expect(age({ years: "12", ranged: "12 yr" })).toBe("12 yr");
  });

  it("keeps an age recorded only in months or days instead of dropping it", () => {
    expect(age({ group: "rum", months: 18 })).toBe("1y 6m".replace("1y 6m", "18m"));
    expect(age({ group: "rum", years: "1", months: 6 })).toBe("1y 6m");
    expect(age({ group: "rum", days: 90 })).toBe("90d");
  });

  it("keeps a whiskey's age statement as the authority over the years derived from it", () => {
    expect(age({ statement: "6 to 8 years", years: "6", source: "derived", ranged: "6 yr" })).toBe("6–8 yrs");
  });

  it("keeps the statement over years derived from it for any spirit", () => {
    expect(age({ group: "rum", statement: "Aged 5 to 7 years", years: "5", source: "derived", ranged: "5 yr" })).toBe("5–7 yrs");
  });

  it("lets years the owner entered stand for a non-whiskey, whatever the statement says", () => {
    expect(age({ group: "rum", statement: "Aged for years", years: "8", source: "entered", ranged: "8 yr" })).toBe("8 yr");
  });

  it("falls back to the statement when there are no numbers, but not for NAS", () => {
    expect(age({ group: "rum", statement: "Aged 12 Years" })).toBe("Aged 12 Years");
    expect(age({ statement: "NAS", ranged: "NAS" })).toBe("NAS");
  });

  it("is null when there is nothing", () => {
    expect(age({})).toBeNull();
  });
});
