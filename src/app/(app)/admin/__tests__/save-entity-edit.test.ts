import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { IDLE_RESULT, type AdminRow } from "@/lib/admin/types";

const list = vi.fn();
const save = vi.fn();
let currentUser = { id: 42, role: "user" };
vi.mock("server-only", () => ({}));
vi.mock("@/lib/map/current-place", () => ({ currentLocation: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((url: string) => { throw new Error("REDIRECT:" + url); }) }));
vi.mock("@/lib/admin/registry", () => ({
  isResourceKey: (key: string) => ["stores", "categories"].includes(key),
  RESOURCES: Object.fromEntries(["stores", "categories"].map((key) => [key, {
    singular: "Item",
    list: (...args: unknown[]) => list(...args),
    save: (...args: unknown[]) => save(...args),
  }])),
}));

import { saveEntityEditAction } from "../actions";

const row: AdminRow = { id: 5, cells: { name: "Test" }, values: { name: "Test", slug: "old-slug" } };

beforeEach(() => {
  currentUser = { id: 42, role: "user" };
  list.mockReset().mockResolvedValueOnce([row]).mockResolvedValueOnce([row]);
  save.mockReset().mockResolvedValue({ ok: true, id: row.id });
  vi.mocked(redirect).mockClear();
  vi.mocked(revalidatePath).mockClear();
});

describe("saveEntityEditAction", () => {
  it("rejects an unknown resource without saving", async () => {
    expect(await saveEntityEditAction("unknown", 5, IDLE_RESULT, new FormData())).toEqual({
      ok: false, error: "That is not something this app manages.",
    });
    expect(list).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects categories for a non-admin without saving", async () => {
    expect(await saveEntityEditAction("categories", 5, IDLE_RESULT, new FormData())).toEqual({
      ok: false, error: "Categories are shared by everyone here, so only an admin can change them.",
    });
    expect(list).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects an id absent from the owner's list without saving", async () => {
    expect(await saveEntityEditAction("stores", 99, IDLE_RESULT, new FormData())).toEqual({
      ok: false, error: "That item could not be found.",
    });
    expect(list).toHaveBeenCalledExactlyOnceWith(42);
    expect(save).not.toHaveBeenCalled();
  });

  it("returns success without redirecting when the href is unchanged", async () => {
    const form = new FormData();
    form.set("name", "Test");
    expect(await saveEntityEditAction("stores", 5, IDLE_RESULT, form)).toEqual({
      ok: true, message: "Item saved.", createdId: 5,
    });
    expect(save).toHaveBeenCalledExactlyOnceWith({ name: "Test" }, 5, 42, undefined);
    expect(list.mock.calls).toEqual([[42], [42]]);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("redirects to the saved slug after revalidation", async () => {
    list.mockReset().mockResolvedValueOnce([row]).mockResolvedValueOnce([
      { ...row, values: { ...row.values, slug: "new-slug" } },
    ]);
    await expect(saveEntityEditAction("stores", 5, IDLE_RESULT, new FormData())).rejects.toThrow("REDIRECT:/stores/new-slug");
    expect(save).toHaveBeenCalledTimes(1);
    expect(list.mock.calls).toEqual([[42], [42]]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/stores");
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(vi.mocked(revalidatePath).mock.invocationCallOrder[1]!).toBeLessThan(vi.mocked(redirect).mock.invocationCallOrder[0]!);
  });

  it("returns a failed save without redirecting or re-reading", async () => {
    const failure = { ok: false, error: "Invalid name", fieldErrors: { name: "Required" } };
    save.mockResolvedValue(failure);
    expect(await saveEntityEditAction("stores", 5, IDLE_RESULT, new FormData())).toEqual(failure);
    expect(list).toHaveBeenCalledExactlyOnceWith(42);
    expect(redirect).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
