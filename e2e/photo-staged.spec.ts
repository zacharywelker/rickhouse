import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/**
 * Saving a photo the page already checked (phase 5A, task 3): the two photo routes take a `staged` token and store the kept bytes
 * with no second download. The link guard rightly refuses a local server, so these stage a file directly in the folder the stage
 * route writes to (`<uploads>/staging/<owner hash>.<token>.<ext>`) and save it through the routes.
 */

const UPLOADS = process.env.UPLOAD_DIR ?? "/data/uploads";
const ownerKey = (id: number | string) => createHash("sha256").update(String(id)).digest("hex").slice(0, 24);

async function query<T extends Record<string, unknown>>(run: (sql: postgres.Sql) => Promise<T[]>): Promise<T[]> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function stage(ownerId: number | string): Promise<{ token: string; file: string }> {
  const token = randomUUID();
  const dir = path.join(UPLOADS, "staging");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${ownerKey(ownerId)}.${token}.png`);
  await writeFile(file, await sharp({ create: { width: 64, height: 64, channels: 3, background: "#aa5500" } }).png().toBuffer());
  return { token, file };
}

let adminId: number;

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  [{ id: adminId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM users WHERE username = 'admin'`)) as [{ id: number }];
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("a staged photo saved to a bottle only leaves the label without one, and the staged file goes", async ({ page }) => {
  const { token, file } = await stage(adminId);
  const answer = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: token, bottleOnly: "1" } })).json();
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  expect(existsSync(file)).toBe(false);
  const [{ images }] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = 1`);
  expect(images).toBe(1);
  const [label] = await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE id = 1`);
  expect(label?.photo_path).toBeNull();
});

test("without bottleOnly a staged photo is stored as one more bottle photo, as an uploaded one always was", async ({ page }) => {
  const { token } = await stage(adminId);
  const answer = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: token } })).json();
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  // Bottle 1 already has a photo from the test above, so this is its second.
  const [{ images }] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = 1`);
  expect(images).toBe(2);
});

test("a staged token cannot be used twice, and another account's is not available", async ({ page }) => {
  const mine = await stage(adminId);
  const first = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: mine.token, bottleOnly: "1" } })).json();
  expect(first.ok).toBe(true);
  const again = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: mine.token, bottleOnly: "1" } })).json();
  expect(again).toEqual({ ok: false, error: "That photo is no longer available. Add it again." });

  const theirs = await stage(adminId + 1000);
  const refused = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: theirs.token, bottleOnly: "1" } })).json();
  expect(refused).toEqual({ ok: false, error: "That photo is no longer available. Add it again." });
  expect(existsSync(theirs.file)).toBe(true);
});

test("a staged photo becomes the label's photo through the label route, and the staged file goes", async ({ page }) => {
  const { token, file } = await stage(adminId);
  const answer = await (await page.request.post("/api/expressions/1/photo", { multipart: { staged: token } })).json();
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  expect(existsSync(file)).toBe(false);
  const [label] = await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE id = 1`);
  expect(label?.photo_path).not.toBeNull();
  const gone = await (await page.request.post("/api/expressions/1/photo", { multipart: { staged: token } })).json();
  expect(gone).toEqual({ ok: false, error: "That photo is no longer available. Add it again." });
});

test("with nothing to save the routes still say so", async ({ page }) => {
  expect(await (await page.request.post("/api/bottles/1/images", { multipart: { bottleOnly: "1" } })).json()).toMatchObject({ ok: false, error: "No images were selected." });
  expect(await (await page.request.post("/api/expressions/1/photo", { multipart: { x: "1" } })).json()).toMatchObject({ ok: false, error: "No image was selected." });
});
