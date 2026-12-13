import { beforeEach, describe, expect, it, vi } from "vitest";

const pinMissingBatch = vi.fn();
const miss = { id: 9, name: "Test store", place: "Nowhereville, Kentucky" };
let geocoding = true;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/map/current-place", () => ({ currentLocation: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: 42, role: "user" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/map/settings", () => ({ getMapSettings: () => ({ geocoding }) }));
vi.mock("@/lib/map/pin-missing", () => ({ pinMissingBatch: (...args: unknown[]) => pinMissingBatch(...args) }));
vi.mock("@/lib/admin/registry", () => ({ isResourceKey: () => true, RESOURCES: {} }));

import { pinMissingAction } from "../actions";

beforeEach(() => {
  geocoding = true;
  pinMissingBatch.mockReset().mockResolvedValue({ pinned: 3, missed: [miss], remaining: 1 });
});

describe("pinMissingAction", () => {
  it("runs one batch for the signed-in account and wraps the result", async () => {
    expect(await pinMissingAction("stores", [5, 6])).toEqual({ ok: true, pinned: 3, missed: [miss], remaining: 1 });
    expect(pinMissingBatch).toHaveBeenCalledExactlyOnceWith("stores", 42, [5, 6]);
  });

  it("refuses a resource that cannot have a pin", async () => {
    expect(await pinMissingAction("categories", [])).toMatchObject({ ok: false });
    expect(pinMissingBatch).not.toHaveBeenCalled();
  });

  it("refuses when lookups are switched off", async () => {
    geocoding = false;
    expect(await pinMissingAction("stores", [])).toMatchObject({ ok: false });
    expect(pinMissingBatch).not.toHaveBeenCalled();
  });

  it("passes on only whole-number ids", async () => {
    await pinMissingAction("stores", [1, 2.5, -3, Number.NaN, 4, Number.MAX_SAFE_INTEGER + 10]);
    expect(pinMissingBatch).toHaveBeenCalledWith("stores", 42, [1, 4]);
  });

  it("refuses an oversized skip list instead of quietly cutting it, which would send the cut ids back to the geocoder", async () => {
    const result = await pinMissingAction("stores", Array.from({ length: 1001 }, (_, i) => i + 1));
    expect(result).toMatchObject({ ok: false });
    expect(pinMissingBatch).not.toHaveBeenCalled();
    await pinMissingAction("stores", Array.from({ length: 1000 }, (_, i) => i + 1));
    expect((pinMissingBatch.mock.calls[0]![2] as number[]).length).toBe(1000);
  });
});
