import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminRow } from "@/lib/admin/types";

const list = vi.fn();
const optionsFor = vi.fn();
let currentUser = { id: 42, role: "user" };
vi.mock("server-only", () => ({}));
vi.mock("@/lib/map/current-place", () => ({ currentLocation: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/admin/registry", () => ({
  isResourceKey: (key: string) => ["brands", "categories", "ingredients"].includes(key),
  RESOURCES: Object.fromEntries(["brands", "categories", "ingredients"].map((key) => [key, {
    singular: "Item",
    fields: [],
    list: (...args: unknown[]) => list(...args),
    optionsFor: (...args: unknown[]) => optionsFor(...args),
  }])),
}));

import { adminEditSpecAction } from "../actions";

const row: AdminRow = { id: 5, cells: { name: "Test" }, values: { name: "Test" } };

beforeEach(() => {
  currentUser = { id: 42, role: "user" };
  list.mockReset().mockResolvedValue([row]);
  optionsFor.mockReset().mockResolvedValue({});
});

describe("adminEditSpecAction", () => {
  it("rejects an unknown resource before loading data", async () => {
    expect(await adminEditSpecAction("unknown", 5)).toEqual({ ok: false, error: "That is not something this app manages." });
    expect(list).not.toHaveBeenCalled();
    expect(optionsFor).not.toHaveBeenCalled();
  });

  it("rejects categories for a non-admin before loading data", async () => {
    expect(await adminEditSpecAction("categories", 5)).toEqual({
      ok: false, error: "Categories are shared by everyone here, so only an admin can change them.",
    });
    expect(list).not.toHaveBeenCalled();
    expect(optionsFor).not.toHaveBeenCalled();
  });

  it("allows categories for an admin", async () => {
    currentUser.role = "admin";
    expect(await adminEditSpecAction("categories", 5)).toMatchObject({ ok: true, row });
  });

  it("rejects an id absent from the owner's list", async () => {
    expect(await adminEditSpecAction("brands", 99)).toEqual({ ok: false, error: "That item could not be found." });
  });

  it("returns the form spec and loads data for the signed-in user", async () => {
    expect(await adminEditSpecAction("brands", 5)).toEqual({ ok: true, singular: "Item", fields: [], options: {}, row });
    expect(list).toHaveBeenCalledExactlyOnceWith(42);
    expect(optionsFor).toHaveBeenCalledExactlyOnceWith(42);
  });

  it("includes ingredients and preserves their lock", async () => {
    const locked = { ...row, locked: { tag: "Built-in", reason: "Built-in ingredient", allowDelete: true } };
    list.mockResolvedValue([locked]);
    expect(await adminEditSpecAction("ingredients", 5)).toMatchObject({ ok: true, row: locked });
  });
});
