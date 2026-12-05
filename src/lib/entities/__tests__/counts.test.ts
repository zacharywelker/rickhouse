import { describe, expect, it } from "vitest";
import { isCountedResource } from "../counts";

describe("isCountedResource", () => {
  it.each([
    "companies", "brands", "distilleries", "mashbills",
    "finishes", "ingredients", "stores", "cooperages",
  ])("accepts %s", (key) => {
    expect(isCountedResource(key)).toBe(true);
  });

  it.each(["categories", "tags", "toString", "constructor", ""])("rejects %s", (key) => {
    expect(isCountedResource(key)).toBe(false);
  });
});
