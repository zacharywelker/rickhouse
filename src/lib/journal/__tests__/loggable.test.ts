import { describe, expect, it } from "vitest";
import { canLogTasting } from "../loggable";

describe("canLogTasting", () => {
  it("accepts the shelf statuses only", () => {
    expect(["owned", "open"].every(canLogTasting)).toBe(true);
    expect(["killed", "sold", "gifted", "wishlist", ""].some(canLogTasting)).toBe(false);
  });
});
