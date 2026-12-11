import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";
import { PINNABLE, type PinnableResource } from "@/lib/map/pinnable";

const mocked = vi.hoisted(() => ({ requireSession: vi.fn(), after: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireSession: mocked.requireSession }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: mocked.after }));

describe.skipIf(!url)("saving a maps link through the authenticated action", () => {
  let db: Db;
  let fx: Fixtures;
  let owner: number;
  let other: number;
  let save: typeof import("@/app/(app)/admin/actions").saveResourceAction;
  let issue: typeof import("@/lib/map-link/preview-token").issueImportPreview;
  let pinRow: typeof import("@/lib/map/pin").pinRow;
  let secret: string;
  const place = { city: "Brooklyn", state: "New York", country: "USA" };
  const pin = { latitude: 40.699625, longitude: -73.980238, approximate: false };
  let serial = 0;

  beforeAll(async () => {
    db = await connect();
    fx = fixtures(db);
    owner = await fx.mkUser();
    other = await fx.mkUser();
    ({ saveResourceAction: save } = await import("@/app/(app)/admin/actions"));
    ({ issueImportPreview: issue } = await import("@/lib/map-link/preview-token"));
    ({ pinRow } = await import("@/lib/map/pin"));
    secret = (await import("@/lib/env")).env().SESSION_SECRET;
  });
  beforeEach(() => {
    mocked.after.mockClear();
    mocked.requireSession.mockResolvedValue({ id: owner, role: "member" });
  });
  afterAll(async () => {
    if (db) {
      await fx?.cleanup();
      await db.end();
    }
  });

  function token(resource: PinnableResource, id: number | null, overrides: Partial<Parameters<typeof issue>[0]> = {}, now?: number) {
    return issue({ ownerId: owner, resource, id, place, pin, ...overrides }, secret, now);
  }
  function submit(resource: PinnableResource, id: number | null, fields: Record<string, string>) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return save(resource, id, { ok: false, error: "" }, form);
  }
  async function row(resource: PinnableResource, id: number) {
    return (await db.sql<{ latitude: number | null; longitude: number | null; city: string | null; state: string | null }>(
      `SELECT latitude, longitude, city, state FROM ${resource} WHERE id = $1`, id,
    ))[0]!;
  }
  const name = () => `Imported Place ${++serial}`;

  it.each(PINNABLE)("stores imported pins on add and edit for %s without scheduling a lookup", async (resource) => {
    const fields = { ...place, state: "NY", name: name() };
    const created = await submit(resource, null, { ...fields, mapImportPreview: token(resource, null) });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error);
    const id = created.createdId!;
    expect(await row(resource, id)).toEqual({ city: "Brooklyn", state: "New York", latitude: pin.latitude, longitude: pin.longitude });
    const nextPin = { ...pin, latitude: 41 };
    const edited = await submit(resource, id, { ...fields, mapImportPreview: token(resource, id, { pin: nextPin }) });
    expect(edited.ok).toBe(true);
    expect(await row(resource, id)).toMatchObject({ latitude: 41, longitude: pin.longitude });
    expect(mocked.after).not.toHaveBeenCalled();
  });

  it("can store an accepted pin without a city and keeps online stores unpinned", async () => {
    const empty = { city: null, state: null, country: null };
    const fields = { name: name() };
    const created = await submit("stores", null, { ...fields, mapImportPreview: token("stores", null, { place: empty }) });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error);
    const id = created.createdId!;
    expect(await row("stores", id)).toMatchObject({ city: null, latitude: pin.latitude });
    expect((await submit("stores", id, { ...fields, isOnline: "on", mapImportPreview: token("stores", id, { place: empty }) })).ok).toBe(true);
    expect(await row("stores", id)).toMatchObject({ latitude: null, longitude: null });
  });

  it("rejects invalid, expired, wrong-owner, and changed-place previews before saving", async () => {
    const fields = { ...place, name: name() };
    for (const [preview, city] of [
      ["invalid", place.city],
      [token("stores", null, {}, 1), place.city],
      [token("stores", null, { ownerId: other }), place.city],
      [token("stores", null), "Albany"],
    ]) {
      const result = await submit("stores", null, { ...fields, city: city!, mapImportPreview: preview! });
      expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/import/i) });
    }
    expect(await db.sql("SELECT id FROM stores WHERE owner_id = $1 AND name = $2", owner, fields.name)).toEqual([]);
  });

  it("keeps an imported pin when an earlier lookup for the same place comes back", async () => {
    const fields = { ...place, name: name() };
    const created = await submit("stores", null, fields);
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error);
    const id = created.createdId!;
    expect(mocked.after).toHaveBeenCalledOnce();

    let finish!: (value: { lat: number; lng: number }) => void;
    const lookup = new Promise<{ lat: number; lng: number }>((resolve) => { finish = resolve; });
    const waiting = pinRow("stores", id, owner, place, { geocode: () => lookup });
    try {
      expect((await submit("stores", id, { ...fields, mapImportPreview: token("stores", id) })).ok).toBe(true);
    } finally {
      finish({ lat: 39, lng: -72 });
    }
    expect(await waiting).toBe(false);
    expect(await row("stores", id)).toMatchObject({ latitude: pin.latitude, longitude: pin.longitude });
  });
});
