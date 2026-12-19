import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/**
 * A bottle's photos (phase 5C-1): its own and its label's together, in an order the person chooses and the page remembers, with label
 * photos hideable for this bottle. The photos are real files under the uploads folder and rows, the way the app leaves them.
 */

const UPLOADS = process.env.UPLOAD_DIR ?? "/data/uploads";
const stamp = () => Date.now().toString(36);
let adminId: number;
let brandId: number;
let categoryId: number;

async function query<T extends Record<string, unknown>>(run: (sql: postgres.Sql) => Promise<T[]>): Promise<T[]> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function photoFile(tag: string, shade: number): Promise<string> {
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const file = `e2e-bpl-${tag}-${stamp()}.jpg`;
  const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: shade, g: 90, b: 140 } } }).jpeg();
  await image.clone().toFile(path.join(UPLOADS, "bottles", file));
  await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
  return file;
}

/** A label with `labelPhotos` gallery photos (the first the hero) and one bottle with `ownPhotos` own photos (the first the primary). */
async function seed(name: string, labelPhotos: number, ownPhotos: number) {
  const [label] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brandId}, ${categoryId}, ${name}, ${`bpl-${name.replace(/\W+/g, "-").toLowerCase()}-${stamp()}`}, ${adminId}) RETURNING id`);
  const labelFiles: string[] = [];
  const labelIds: number[] = [];
  for (let i = 0; i < labelPhotos; i++) {
    const file = await photoFile(`l${i}`, 40 + i * 70);
    labelFiles.push(file);
    const [row] = await query<{ id: number }>((sql) => sql`
      INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order)
      VALUES (${label!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}) RETURNING id`);
    labelIds.push(row!.id);
  }
  const [bottle] = await query<{ id: number }>((sql) => sql`INSERT INTO bottles (expression_id, owner_id) VALUES (${label!.id}, ${adminId}) RETURNING id`);
  const ownFiles: string[] = [];
  for (let i = 0; i < ownPhotos; i++) {
    const file = await photoFile(`o${i}`, 200 - i * 50);
    ownFiles.push(file);
    await query((sql) => sql`
      INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary, sort_order, kind)
      VALUES (${bottle!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}, ${i === 0 ? "catalog" : "life"}) RETURNING id`);
  }
  return { label: label!.id, bottle: bottle!.id, labelFiles, labelIds, ownFiles, name };
}

const card = async (bottle: number) => (await query<{ thumb_path: string | null }>((sql) => sql`SELECT thumb_path FROM bottle_list WHERE id = ${bottle}`))[0]!.thumb_path;
const photos = (page: Page) => page.locator("ul:has(> li[draggable])").first().locator("> li");
// The bottle page keeps its editor in the Manage photos dialog, and the big photo is the one beside it.
const hero = (page: Page, _name: string) => page.locator(".fg-photo img").first();
async function openManage(page: Page) {
  await page.getByRole("button", { name: "Manage photos", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Manage photos" })).toBeVisible();
}

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  [{ id: adminId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM users WHERE username = 'admin'`)) as [{ id: number }];
  [{ id: categoryId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM categories WHERE name = 'Bourbon' LIMIT 1`)) as [{ id: number }];
  [{ id: brandId }] = (await query<{ id: number }>((sql) => sql`INSERT INTO brands (name, slug, owner_id) VALUES ('Gallery Brand', 'gallery-brand-bpl', ${adminId}) RETURNING id`)) as [{ id: number }];
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the bottle page shows its own photo, then the label's two, the label's tagged", async ({ page }) => {
  const { bottle, name } = await seed("Order", 2, 1);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(photos(page)).toHaveCount(3);
  await expect(photos(page).nth(0).getByText("Main", { exact: true })).toBeVisible();
  await expect(photos(page).nth(0).getByText("Label photo", { exact: true })).toHaveCount(0);
  await expect(photos(page).nth(1).getByText("Label photo", { exact: true })).toBeVisible();
  await expect(photos(page).nth(2).getByText("Label photo", { exact: true })).toBeVisible();
  await expect(hero(page, name)).toBeVisible();
});

test("Remove photo and Use as label photo are on own photos; Hide for this bottle is on label photos", async ({ page }) => {
  const { bottle } = await seed("Buttons", 1, 1);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  const own = photos(page).nth(0);
  const label = photos(page).nth(1);
  await expect(own.getByRole("button", { name: "Remove photo" })).toHaveCount(1);
  await expect(own.getByRole("button", { name: "Use as label photo" })).toHaveCount(1);
  await expect(own.getByRole("button", { name: "Hide for this bottle" })).toHaveCount(0);
  await expect(label.getByRole("button", { name: "Hide for this bottle" })).toHaveCount(1);
  await expect(label.getByRole("button", { name: "Remove photo" })).toHaveCount(0);
  await expect(label.getByRole("button", { name: "Use as label photo" })).toHaveCount(0);
});

test("Make hero photo on a label photo moves it first: the big photo and the bottle's card change", async ({ page }) => {
  const { bottle, labelFiles, ownFiles, name } = await seed("MakeHero", 2, 1);
  expect(await card(bottle)).toBe(`bottles/thumbs/${ownFiles[0]}`);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await photos(page).nth(2).getByRole("button", { name: "Make main" }).click({ force: true });
  await expect(photos(page).nth(0).getByText("Main", { exact: true })).toBeVisible();
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[1]!), { timeout: 10_000 });
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[1]}`);
  await page.reload();
  await openManage(page);
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[1]!));
});

test("dragging a label photo to the front makes it the hero, and the order is remembered", async ({ page }) => {
  const { bottle, labelFiles, name } = await seed("Drag", 2, 1);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await photos(page).nth(1).dragTo(photos(page).nth(0));
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[0]!), { timeout: 10_000 });
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[0]}`);
  await page.reload();
  await openManage(page);
  await expect(photos(page).nth(0).getByText("Label photo", { exact: true })).toBeVisible();
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[0]!));
});

test("Hide for this bottle moves a label photo to the Hidden tray and the card moves on; Show brings it back last", async ({ page }) => {
  const { bottle, labelFiles, name } = await seed("Hide", 2, 0);
  expect(await card(bottle)).toBe(`bottles/thumbs/${labelFiles[0]}`);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(photos(page)).toHaveCount(2);
  await photos(page).nth(0).getByRole("button", { name: "Hide for this bottle" }).click({ force: true });
  await expect(photos(page)).toHaveCount(1);
  const tray = page.getByRole("region", { name: "Hidden photos" });
  await expect(tray).toBeVisible();
  await expect(tray.getByText("Hidden for this bottle (1)")).toBeVisible();
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[1]!));
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[1]}`);
  // Hidden only for this bottle: the label still has both.
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = (SELECT expression_id FROM bottles WHERE id = ${bottle})`)).toHaveLength(2);
  await tray.getByRole("button", { name: "Show this photo again" }).click();
  await expect(photos(page)).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Hidden photos" })).toHaveCount(0);
  // It comes back last, so the hero is still the one that was left.
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[1]!));
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[1]}`);
});

test("a photo added to the label afterwards appears last on the bottle", async ({ page }) => {
  const { bottle, label, labelFiles, name } = await seed("Late", 1, 0);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await photos(page).nth(0).getByRole("button", { name: "Hide for this bottle" }).click({ force: true });
  await page.getByRole("region", { name: "Hidden photos" }).getByRole("button", { name: "Show this photo again" }).click();
  await expect(photos(page)).toHaveCount(1);
  // The save of that layout has to land before the label gets another photo, or the order below is not the one under test.
  await expect.poll(async () => (await query<{ hidden: boolean }>((sql) => sql`SELECT hidden FROM bottle_photo_layout WHERE bottle_id = ${bottle}`)).map((row) => row.hidden)).toEqual([false]);
  const late = await photoFile("late", 10);
  await query((sql) => sql`INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order) VALUES (${label}, ${`bottles/${late}`}, ${`bottles/thumbs/${late}`}, false, 0) RETURNING id`);
  await page.reload();
  await openManage(page);
  await expect(photos(page)).toHaveCount(2);
  // The saved layout placed the first photo; the late one follows it.
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[0]!));
});

/** A vintage of the bottle's label with a photo; the bottle is moved to it unless `assign` is false. */
async function addVintage(label: number, bottle: number, tag: string, assign = true) {
  const file = await photoFile(`v-${tag}`, 120);
  const [release] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expression_releases (expression_id, name, release_year, photo_path, photo_thumb_path) VALUES (${label}, ${`Batch ${tag}`}, 2023, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}) RETURNING id`);
  if (assign) await query((sql) => sql`UPDATE bottles SET release_id = ${release!.id} WHERE id = ${bottle} RETURNING id`);
  return { id: release!.id, file };
}

test("a bottle from a vintage with a photo lists it between its own photo and the label's, tagged with the vintage's name", async ({ page }) => {
  const { bottle, label, labelFiles, ownFiles } = await seed("VintageOrder", 1, 1);
  const vintage = await addVintage(label, bottle, "A");
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(photos(page)).toHaveCount(3);
  await expect(photos(page).nth(0).getByText("Main", { exact: true })).toBeVisible();
  await expect(photos(page).nth(1).getByText(/vintage Batch A/i)).toBeVisible();
  await expect(photos(page).nth(2).getByText("Label photo", { exact: true })).toBeVisible();
  // Own, then the vintage's, then the label's: the card follows the first.
  expect(await card(bottle)).toBe(`bottles/thumbs/${ownFiles[0]}`);
  expect(labelFiles).toHaveLength(1);
  expect(vintage.file).toContain("e2e-bpl-v-A");
});

test("an untouched bottle from a vintage with a photo and no photos of its own has the vintage's photo as its hero, badged Main", async ({ page }) => {
  const { bottle, label, labelFiles, name } = await seed("VintageHero", 1, 0);
  const vintage = await addVintage(label, bottle, "B");
  expect(await card(bottle)).toBe(`bottles/thumbs/${vintage.file}`);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(vintage.file));
  await expect(photos(page)).toHaveCount(2);
  await expect(photos(page).nth(0).getByText(/vintage Batch B/i)).toBeVisible();
  await expect(photos(page).nth(0).getByText("Main", { exact: true })).toBeVisible();
  // Make hero photo on the label's photo places it first.
  await photos(page).nth(1).getByRole("button", { name: "Make main" }).click({ force: true });
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[0]!), { timeout: 10_000 });
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[0]}`);
});

test("Hide for this bottle on the vintage's photo moves it to the Hidden tray and the card moves on; Show brings it back last", async ({ page }) => {
  const { bottle, label, labelFiles, name } = await seed("VintageHide", 1, 0);
  const vintage = await addVintage(label, bottle, "C");
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(photos(page)).toHaveCount(2);
  await photos(page).nth(0).getByRole("button", { name: "Hide for this bottle" }).click({ force: true });
  const tray = page.getByRole("region", { name: "Hidden photos" });
  await expect(tray.getByText("Hidden for this bottle (1)")).toBeVisible();
  await expect(photos(page)).toHaveCount(1);
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(labelFiles[0]!), { timeout: 10_000 });
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[0]}`);
  // Hidden only for this bottle: the vintage still has its photo.
  expect((await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expression_releases WHERE id = ${vintage.id}`))[0]!.photo_path).toBe(`bottles/${vintage.file}`);
  await tray.getByRole("button", { name: "Show this photo again" }).click();
  await expect(photos(page)).toHaveCount(2);
  await expect(photos(page).nth(1).getByText(/vintage Batch C/i)).toBeVisible();
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${labelFiles[0]}`);
});

test("dragging the vintage's photo to the front makes it the hero, and the order is remembered", async ({ page }) => {
  const { bottle, label, ownFiles, name } = await seed("VintageDrag", 0, 1);
  const vintage = await addVintage(label, bottle, "D");
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(photos(page)).toHaveCount(2);
  await photos(page).nth(1).dragTo(photos(page).nth(0));
  await expect(hero(page, name)).toHaveAttribute("src", new RegExp(vintage.file), { timeout: 10_000 });
  await expect.poll(() => card(bottle)).toBe(`bottles/thumbs/${vintage.file}`);
  await page.reload();
  await openManage(page);
  await expect(photos(page).nth(0).getByText(/vintage Batch D/i)).toBeVisible();
  expect(ownFiles).toHaveLength(1);
});

test("moving the bottle to another vintage drops the first vintage's photo from its page, and moving it back restores it", async ({ page }) => {
  const { bottle, label } = await seed("VintageMove", 1, 0);
  const first = await addVintage(label, bottle, "E");
  const second = await addVintage(label, bottle, "F", false);
  await page.goto(`/bottles/${bottle}`);
  await openManage(page);
  await expect(photos(page).nth(0).getByText(/vintage Batch E/i)).toBeVisible();
  await query((sql) => sql`UPDATE bottles SET release_id = ${second.id} WHERE id = ${bottle} RETURNING id`);
  await page.reload();
  await openManage(page);
  await expect(photos(page).nth(0).getByText(/vintage Batch F/i)).toBeVisible();
  await expect(page.getByText(/vintage Batch E/i)).toHaveCount(0);
  await query((sql) => sql`UPDATE bottles SET release_id = ${first.id} WHERE id = ${bottle} RETURNING id`);
  await page.reload();
  await openManage(page);
  await expect(photos(page).nth(0).getByText(/vintage Batch E/i)).toBeVisible();
});
