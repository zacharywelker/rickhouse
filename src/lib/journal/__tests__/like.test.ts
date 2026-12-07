import { describe, expect, it } from "vitest";
import { likePattern } from "../like";

describe("likePattern", () => {
  it("escapes literal percent, underscore and backslash for Postgres LIKE", () => {
    expect(likePattern("50%_a\\b")).toBe("%50\\%\\_a\\\\b%");
  });

  it("limits the trimmed term to 100 characters before escaping", () => {
    expect(likePattern("a".repeat(150))).toBe(`%${"a".repeat(100)}%`);
    expect(likePattern(`${"a".repeat(99)}%extra`)).toBe(`%${"a".repeat(99)}\\%%`);
    expect(likePattern("  caramel  ")).toBe("%caramel%");
  });

  it("treats whitespace-only search as empty", () => {
    expect(likePattern("  ")).toBe("%%");
  });
});
