import { describe, expect, it } from "vitest";
import { createSessionGuard } from "../session-guard";

describe("createSessionGuard", () => {
  it("an id is current until the session is invalidated", () => {
    const guard = createSessionGuard();
    const id = guard.begin();
    expect(guard.isCurrent(id)).toBe(true);
    guard.invalidate();
    expect(guard.isCurrent(id)).toBe(false);
  });

  it("an id taken before an invalidate stays stale after a newer one begins", () => {
    const guard = createSessionGuard();
    const old = guard.begin();
    guard.invalidate();
    const fresh = guard.begin();
    expect(guard.isCurrent(old)).toBe(false);
    expect(guard.isCurrent(fresh)).toBe(true);
  });
});
