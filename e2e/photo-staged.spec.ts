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

async function stage(ownerId: number | string, bytes?: Buffer): Promise<{ token: string; file: string }> {
  const token = randomUUID();
  const dir = path.join(UPLOADS, "staging");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${ownerKey(ownerId)}.${token}.png`);
  await writeFile(file, bytes ?? (await sharp({ create: { width: 64, height: 64, channels: 3, background: "#aa5500" } }).png().toBuffer()));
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
  const [row] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = 1`);
  expect(row?.images).toBe(1);
  const [label] = await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE id = 1`);
  expect(label?.photo_path).toBeNull();
});

test("without bottleOnly a staged photo is stored as one more bottle photo, as an uploaded one always was", async ({ page }) => {
  const { token } = await stage(adminId);
  const answer = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: token } })).json();
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  // Bottle 1 already has a photo from the test above, so this is its second.
  const [row] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = 1`);
  expect(row?.images).toBe(2);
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

test("two saves racing for one staged photo store it once", async ({ page }) => {
  const [before] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = 1`);
  const { token } = await stage(adminId);
  const answers = await Promise.all(
    [0, 1, 2].map(() => page.request.post("/api/bottles/1/images", { multipart: { staged: token, bottleOnly: "1" } }).then((response) => response.json())),
  );
  expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
  for (const lost of answers.filter((answer) => !answer.ok)) expect(lost.error).toBe("That photo is no longer available. Add it again.");
  const [after] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = 1`);
  expect((after?.images ?? 0) - (before?.images ?? 0)).toBe(1);
});

test("photos are stored in the order they were sent, staged and files mixed", async ({ page }) => {
  const fresh = await query<{ id: number }>((sql) => sql`INSERT INTO bottles (owner_id, expression_id) SELECT owner_id, expression_id FROM bottles WHERE id = 1 RETURNING id`);
  const bottleId = fresh[0]!.id;
  const { token } = await stage(adminId);
  const small = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#0055aa" } }).png().toBuffer();
  // Staged (64 px) first, then a file (32 px): the staged one is the hero.
  const answer = await (await page.request.post(`/api/bottles/${bottleId}/images`, { multipart: { staged: token, images: { name: "b.png", mimeType: "image/png", buffer: small }, bottleOnly: "1" } })).json();
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  const rows = await query<{ file_path: string; is_primary: boolean }>((sql) => sql`SELECT file_path, is_primary FROM bottle_images WHERE bottle_id = ${bottleId} ORDER BY sort_order`);
  expect(rows).toHaveLength(2);
  const widths = await Promise.all(rows.map(async (row) => (await sharp(path.join(UPLOADS, row.file_path)).metadata()).width));
  expect(widths).toEqual([64, 32]);
  expect(rows.map((row) => row.is_primary)).toEqual([true, false]);
});

test("a save that fails gives the staged photo back", async ({ page }) => {
  const broken = await stage(adminId, Buffer.from("this is not an image at all"));
  const answer = await (await page.request.post("/api/bottles/1/images", { multipart: { staged: broken.token, bottleOnly: "1" } })).json();
  expect(answer.ok).toBe(false);
  expect(existsSync(broken.file)).toBe(true);
  expect(existsSync(`${broken.file}.claimed`)).toBe(false);
  const label = await stage(adminId, Buffer.from("neither is this"));
  const labelAnswer = await (await page.request.post("/api/expressions/1/photo", { multipart: { staged: label.token } })).json();
  expect(labelAnswer.ok).toBe(false);
  expect(existsSync(label.file)).toBe(true);
});
