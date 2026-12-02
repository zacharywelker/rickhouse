import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, fixtures, url, type Cat, type Db, type Fixtures } from "@/lib/tournaments/__tests__/fixtures";

const session = vi.hoisted(() => ({ id: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: session.id }) }));

/** Opt-in: needs TOURNAMENT_TEST_DATABASE_URL naming a throwaway migrated database. Writes real files to a temp uploads folder. */
describe.skipIf(!url)("deleting and merging labels that have a photo gallery, against a real database", () => {
  let m: Db;
  let fx: Fixtures;
  let cat: Cat;
  let owner: number;
  let uploads: string;
  let photos: typeof import("../label-photos");
  let mergeLabels: typeof import("../merge").mergeLabels;
  let deleteExpressionAction: typeof import("@/app/(app)/expressions/actions").deleteExpressionAction;
  let deleteRows: typeof import("@/lib/bulk-editor/rows").deleteRows;
  let storeBytes: typeof import("@/lib/images").storeBottleImageBytes;
  let n = 0;

  const mkLabel = () => fx.mkLabel(owner, cat.rum, `Merge delete ${(n += 1)}`);
  /** A real stored file, added to the label's gallery. */
  const addPhoto = async (label: number, opts: { hero?: boolean } = {}) => {
    n += 1;
    const bytes = await sharp({ create: { width: 700, height: 700, channels: 3, background: { r: n % 256, g: 40, b: 90 } } }).jpeg().toBuffer();
    const stored = await storeBytes(bytes, "image/jpeg");
    const row = (await photos.addLabelPhoto(owner, label, stored, opts))!;
    return { ...row, stored };
  };
  const onDisk = (relative: string | null) => relative !== null && existsSync(join(uploads, relative));
  const pointer = async (label: number) => (await m.sql<{ photo_path: string | null }>(`SELECT photo_path FROM expressions WHERE id = $1`, label))[0]!.photo_path;

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), "rickhouse-merge-"));
    process.env.UPLOAD_DIR = uploads;
    m = await connect();
    fx = fixtures(m);
    cat = await fx.mkCategories();
    owner = await fx.mkUser();
    session.id = owner;
    photos = await import("../label-photos");
    mergeLabels = (await import("../merge")).mergeLabels;
    deleteExpressionAction = (await import("@/app/(app)/expressions/actions")).deleteExpressionAction;
    deleteRows = (await import("@/lib/bulk-editor/rows")).deleteRows;
    storeBytes = (await import("@/lib/images")).storeBottleImageBytes;
  }, 60_000);
  afterAll(async () => {
    if (m) {
      await fx.cleanup();
      await m.end();
    }
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it("deleting a label with three photos removes all three files and their thumbnails", async () => {
    const label = await mkLabel();
    const three = [await addPhoto(label), await addPhoto(label), await addPhoto(label)];
    expect(three.every((photo) => onDisk(photo.filePath) && onDisk(photo.thumbPath))).toBe(true);
    expect(await deleteExpressionAction(label)).toMatchObject({ ok: true });
    expect(three.some((photo) => onDisk(photo.filePath) || onDisk(photo.thumbPath))).toBe(false);
    expect(await m.sql(`SELECT 1 FROM expression_photos WHERE expression_id = $1`, label)).toHaveLength(0);
  });

  it("a photo added while the label is being deleted is cleaned up, not left on disk", async () => {
    const label = await mkLabel();
    const bytes = await sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 200, g: 40, b: 40 } } }).jpeg().toBuffer();
    const late = await storeBytes(bytes, "image/jpeg");
    const { db } = await import("@/db");
    const { expressions, expressionPhotos } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => (locked = resolve));
    // A writer that has the label's lock and an uncommitted photo, the way addLabelPhoto does, until the gate opens.
    const writer = db.transaction(async (tx) => {
      await tx.select({ id: expressions.id }).from(expressions).where(eq(expressions.id, label)).for("update");
      await tx.insert(expressionPhotos).values({ expressionId: label, filePath: late.filePath, thumbPath: late.thumbPath, isHero: true, sortOrder: 0 });
      locked();
      await gate;
    });
    await holding;
    let finished = false;
    const deleting = deleteExpressionAction(label).then((result) => ((finished = true), result));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(finished).toBe(false); // waiting for the writer's lock
    release();
    await writer;
    expect(await deleting).toMatchObject({ ok: true });
    expect(onDisk(late.filePath) || onDisk(late.thumbPath)).toBe(false);
  });

  it("bulk-deleting a label does the same", async () => {
    const label = await mkLabel();
    const two = [await addPhoto(label), await addPhoto(label)];
    const outcome = await deleteRows(owner, { labelIds: [label], bottleIds: [] });
    expect(outcome.deletedLabels).toBe(1);
    expect(two.some((photo) => onDisk(photo.filePath) || onDisk(photo.thumbPath))).toBe(false);
  });

  it("merging keeps the survivor's hero, adds the other's photos after its own, and deletes no file", async () => {
    const survivor = await mkLabel();
    const source = await mkLabel();
    const own = await addPhoto(survivor);
    const extra = await addPhoto(survivor);
    const theirs = [await addPhoto(source), await addPhoto(source)];
    await mergeLabels(owner, source, survivor, []);
    const list = await photos.listLabelPhotos(survivor, owner);
    expect(list.map((photo) => photo.id)).toEqual([own.id, extra.id, theirs[0]!.id, theirs[1]!.id]);
    expect(list.map((photo) => photo.isHero)).toEqual([true, false, false, false]);
    expect(new Set(list.map((photo) => photo.sortOrder)).size).toBe(4);
    expect(await pointer(survivor)).toBe(own.filePath);
    expect([own, extra, ...theirs].every((photo) => onDisk(photo.filePath) && onDisk(photo.thumbPath))).toBe(true);
    expect(await m.sql(`SELECT 1 FROM expressions WHERE id = $1`, source)).toHaveLength(0);
  });

  it("merging into a label with no photo makes the other's hero the survivor's hero and the pointer follows", async () => {
    const survivor = await mkLabel();
    const source = await mkLabel();
    const first = await addPhoto(source);
    const second = await addPhoto(source);
    await mergeLabels(owner, source, survivor, []);
    const list = await photos.listLabelPhotos(survivor, owner);
    expect(list.map((photo) => photo.id)).toEqual([first.id, second.id]);
    expect(list[0]!.isHero).toBe(true);
    expect(await pointer(survivor)).toBe(first.filePath);
    expect(onDisk(first.filePath) && onDisk(second.filePath)).toBe(true);
  });

  it("merging a label with no photos leaves the survivor's gallery alone", async () => {
    const survivor = await mkLabel();
    const source = await mkLabel();
    const own = await addPhoto(survivor);
    await mergeLabels(owner, source, survivor, []);
    expect((await photos.listLabelPhotos(survivor, owner)).map((photo) => photo.id)).toEqual([own.id]);
    expect(await pointer(survivor)).toBe(own.filePath);
  });
});
