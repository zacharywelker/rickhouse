import { describe, expect, it } from "vitest";
import { labelFullName } from "../label-name";

describe("labelFullName", () => {
  it("puts the brand first", () => {
    expect(labelFullName("High West", "Campfire")).toBe("High West Campfire");
    expect(labelFullName("Willett", "Family Estate Single Barrel Bourbon")).toBe("Willett Family Estate Single Barrel Bourbon");
  });
  it("does not repeat a brand the name already starts with", () => {
    expect(labelFullName("Weller", "Weller 12")).toBe("Weller 12");
    expect(labelFullName("weller", "WELLER Special Reserve")).toBe("WELLER Special Reserve");
    expect(labelFullName("Old Forester", "Old Forester 1920")).toBe("Old Forester 1920");
  });
  it("handles an empty brand and a name equal to the brand", () => {
    expect(labelFullName("", "Campfire")).toBe("Campfire");
    expect(labelFullName("Weller", "")).toBe("Weller");
    expect(labelFullName("Weller", "weller")).toBe("weller");
  });
  it("is not fooled by a name that only shares the first letters", () => {
    expect(labelFullName("Old", "Oldfield")).toBe("Old Oldfield");
  });
});
