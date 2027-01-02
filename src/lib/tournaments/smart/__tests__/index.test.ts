import { describe, expect, it } from "vitest";
import * as smart from "../index";

describe("smart index", () => {
  it("exports the whole public surface", () => {
    for (const name of ["smartGroup", "resolveAll", "resolveProof", "PULL_KEYS", "explainFlight", "mergeLocked"]) {
      expect(smart).toHaveProperty(name);
    }
  });
});
