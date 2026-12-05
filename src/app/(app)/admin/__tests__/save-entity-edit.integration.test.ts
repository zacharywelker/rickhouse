import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { IDLE_RESULT } from "@/lib/admin/types";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

vi.mock("server-only", () => ({}));
let currentUser = { id: 0, role: "user" };
vi.mock("@/lib/auth", () => ({ requireSession: async () => currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error("REDIRECT:" + url); } }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. */
describe.skipIf(!url)("saveEntityEditAction against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let owner: number;
  let stranger: number;
  let storeId: number;
  let name: string;
  let slug: string;
  let saveEntityEditAction: typeof import("../actions").saveEntityEditAction;

  beforeAll(async () => {
    m = await connect();
    fx = fixtures(m);
    ({ saveEntityEditAction } = await import("../actions"));
    owner = await fx.mkUser();
    stranger = await fx.mkUser();
    const stamp = `${owner}-${Date.now()}`;
    name = `Test Store ${stamp}`;
    slug = `test-store-${stamp}`;
    storeId = (await m.sql<{ id: number }>(
      `INSERT INTO stores (owner_id, name, slug) VALUES ($1, $2, $3) RETURNING id`, owner, name, slug,
    ))[0]!.id;
  });

  afterAll(async () => {
    if (m) {
      try {
        await fx.cleanup();
      } finally {
        await m.end();
      }
    }
  });

  function formData(storeSlug: string, notes: string): FormData {
    const form = new FormData();
    form.set("name", name);
    form.set("slug", storeSlug);
    form.set("notes", notes);
    return form;
  }

  async function readStore() {
    return (await m.sql<{ name: string; slug: string; notes: string | null }>(
      `SELECT name, slug, notes FROM stores WHERE id = $1`, storeId,
    ))[0]!;
  }

  it("redirects the owner to the new slug and persists the change", async () => {
    currentUser = { id: owner, role: "user" };
    const newSlug = `${slug}-new`;
    await expect(saveEntityEditAction("stores", storeId, IDLE_RESULT, formData(newSlug, "")))
      .rejects.toThrow(`REDIRECT:/stores/${newSlug}`);
    expect((await readStore()).slug).toBe(newSlug);
  });

  it("saves only notes for the owner without redirecting", async () => {
    currentUser = { id: owner, role: "user" };
    const before = await readStore();
    expect(await saveEntityEditAction("stores", storeId, IDLE_RESULT, formData(before.slug, "Updated notes")))
      .toMatchObject({ ok: true });
    expect(await readStore()).toEqual({ ...before, notes: "Updated notes" });
  });

  it("rejects a stranger and leaves the owner's row unchanged", async () => {
    currentUser = { id: stranger, role: "user" };
    const before = await readStore();
    expect(await saveEntityEditAction("stores", storeId, IDLE_RESULT, formData(`${slug}-stranger`, "Stranger notes")))
      .toEqual({ ok: false, error: "That item could not be found." });
    expect(await readStore()).toEqual(before);
  });
});
