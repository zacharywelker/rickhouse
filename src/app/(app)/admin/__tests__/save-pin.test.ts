import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_RESULT } from "@/lib/admin/types";

const save = vi.fn();
const list = vi.fn();
const pinRow = vi.fn();
const scheduled: Array<() => unknown> = [];
let geocoding = true;
const user = { id: 42, role: "user" };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/map/current-place", () => ({ currentLocation: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => user }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: (callback: () => unknown) => void scheduled.push(callback) }));
vi.mock("@/lib/map/pin", () => ({ pinRow: (...args: unknown[]) => pinRow(...args) }));
vi.mock("@/lib/map/settings", () => ({ getMapSettings: () => ({ geocoding }) }));
vi.mock("@/lib/admin/registry", () => ({
  isResourceKey: (key: string) => ["stores", "categories"].includes(key),
  RESOURCES: Object.fromEntries(
    ["stores", "categories"].map((key) => [key, { singular: "Item", list: (...args: unknown[]) => list(...args), save: (...args: unknown[]) => save(...args) }]),
  ),
}));

import { saveResourceAction } from "../actions";

const pin = { city: "Louisville", state: "Kentucky", country: "USA" };

beforeEach(() => {
  scheduled.length = 0;
  geocoding = true;
  pinRow.mockReset().mockResolvedValue(true);
  list.mockReset();
  save.mockReset().mockResolvedValue({ ok: true, id: 5, pin });
});

describe("saveResourceAction schedules the pin lookup", () => {
  it("after a save that asks for one, runs exactly one lookup for that row", async () => {
    const result = await saveResourceAction("stores", null, IDLE_RESULT, new FormData());
    expect(result.ok).toBe(true);
    expect(scheduled).toHaveLength(1);
    expect(pinRow).not.toHaveBeenCalled();
    await scheduled[0]!();
    expect(pinRow).toHaveBeenCalledExactlyOnceWith("stores", 5, 42, pin);
  });

  it("schedules nothing when the save asked for no lookup", async () => {
    save.mockResolvedValue({ ok: true, id: 5 });
    await saveResourceAction("stores", 5, IDLE_RESULT, new FormData());
    expect(scheduled).toHaveLength(0);
  });

  it("schedules nothing when lookups are turned off", async () => {
    geocoding = false;
    await saveResourceAction("stores", null, IDLE_RESULT, new FormData());
    expect(scheduled).toHaveLength(0);
  });

  it("schedules nothing when the save failed", async () => {
    save.mockResolvedValue({ ok: false, error: "No." });
    await saveResourceAction("stores", null, IDLE_RESULT, new FormData());
    expect(scheduled).toHaveLength(0);
  });

  it("schedules nothing for a resource that cannot have a pin", async () => {
    await saveResourceAction("categories", null, IDLE_RESULT, new FormData());
    expect(scheduled).toHaveLength(0);
  });
});
