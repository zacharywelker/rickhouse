import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/**
 * A label's photo gallery (phase 5B): the strip under the large photo, making another photo the hero, and removing photos. The
 * photos are real files under the uploads folder and rows in expression_photos, the way the label photo route leaves them.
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

/** A label with the given photos (the first is the hero), as `expression_photos` rows and files on disk. Returns the label id and the file names. */
async function labelWithPhotos(name: string, count: number): Promise<{ id: number; names: string[] }> {
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const file = `e2e-gal-${stamp()}-${i}.jpg`;
    const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 60 + i * 60, g: 90, b: 140 } } }).jpeg();
    await image.clone().toFile(path.join(UPLOADS, "bottles", file));
    await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
    names.push(file);
  }
  const [label] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expressions (brand_id, category_id, name, slug, owner_id, photo_path, photo_thumb_path)
    VALUES (${brandId}, ${categoryId}, ${name}, ${`gal-${name.replace(/\W+/g, "-").toLowerCase()}-${stamp()}`}, ${adminId},
            ${names.length ? `bottles/${names[0]}` : null}, ${names.length ? `bottles/thumbs/${names[0]}` : null})
    RETURNING id`);
  for (const [i, file] of names.entries()) {
    await query((sql) => sql`
      INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order)
      VALUES (${label!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}) RETURNING id`);
  }
  return { id: label!.id, names };
}

const pointer = async (label: number) => (await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE id = ${label}`))[0]!.photo_path;

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  [{ id: adminId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM users WHERE username = 'admin'`)) as [{ id: number }];
  [{ id: categoryId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM categories WHERE name = 'Bourbon' LIMIT 1`)) as [{ id: number }];
  [{ id: brandId }] = (await query<{ id: number }>((sql) => sql`INSERT INTO brands (name, slug, owner_id) VALUES ('Gallery Brand', 'gallery-brand-e2e', ${adminId}) RETURNING id`)) as [{ id: number }];
});

test("a label with two photos shows both; making the second the hero changes the large photo and the label's pointer", async ({ page }) => {
  const { id, names } = await labelWithPhotos("Two Photos", 2);
  await signIn(page);
  await page.goto(`/expressions/${id}`);
  const strip = page.getByRole("list", { name: "Label photos" });
  await expect(strip.getByRole("listitem")).toHaveCount(2);
  const large = page.locator(`img[alt="Gallery Brand Two Photos"]`);
  await expect(large).toHaveAttribute("src", new RegExp(names[0]!));
  await page.getByRole("button", { name: "Make photo 2 the hero" }).click();
  await expect(large).toHaveAttribute("src", new RegExp(names[1]!));
  await expect.poll(() => pointer(id)).toBe(`bottles/${names[1]}`);
  // The first photo is now second in the strip, and can be made the hero again.
  await expect(page.getByRole("button", { name: "Make photo 2 the hero" })).toBeVisible();
});

test("removing the hero promotes the other photo; the last one removed leaves 'No photo yet'", async ({ page }) => {
  const { id, names } = await labelWithPhotos("Remove Photos", 2);
  await signIn(page);
  await page.goto(`/expressions/${id}`);
  await page.getByRole("button", { name: "Remove photo 1" }).click();
  const large = page.locator(`img[alt="Gallery Brand Remove Photos"]`);
  await expect(large).toHaveAttribute("src", new RegExp(names[1]!));
  await expect.poll(() => pointer(id)).toBe(`bottles/${names[1]}`);
  // One photo left: no strip, and the controls' Remove takes it.
  await expect(page.getByRole("list", { name: "Label photos" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("No photo yet")).toBeVisible();
  await expect.poll(() => pointer(id)).toBeNull();
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${id}`)).toHaveLength(0);
});

test("a photo added from the label page joins the gallery and becomes the hero", async ({ page }) => {
  const { id, names } = await labelWithPhotos("Add Photo", 1);
  await signIn(page);
  await page.goto(`/expressions/${id}`);
  await page.getByLabel("Upload label photo").setInputFiles(path.join(__dirname, "fixtures", "bottle.jpg"));
  await expect(page.getByRole("list", { name: "Label photos" }).getByRole("listitem")).toHaveCount(2);
  expect(await pointer(id)).not.toBe(`bottles/${names[0]}`);
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${id}`)).toHaveLength(2);
});

test("the label page lists each vintage's photo with its name, linking to the vintage", async ({ page }) => {
  const { id } = await labelWithPhotos("Vintage Row", 1);
  const vintages: number[] = [];
  for (const [tag, withPhoto] of [["A", true], ["B", true], ["C", false]] as const) {
    const file = `e2e-gal-vr-${tag}-${stamp()}.jpg`;
    if (withPhoto) {
      await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
      const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 120, g: tag === "A" ? 60 : 160, b: 90 } } }).jpeg();
      await image.clone().toFile(path.join(UPLOADS, "bottles", file));
      await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
    }
    const [row] = await query<{ id: number }>((sql) => sql`
      INSERT INTO expression_releases (expression_id, name, release_year, photo_path, photo_thumb_path)
      VALUES (${id}, ${`Batch ${tag}`}, 2023, ${withPhoto ? `bottles/${file}` : null}, ${withPhoto ? `bottles/thumbs/${file}` : null}) RETURNING id`);
    vintages.push(row!.id);
  }
  await signIn(page);
  await page.goto(`/expressions/${id}`);
  const row = page.getByRole("region", { name: "Vintage photos" });
  await expect(row).toBeVisible();
  // The two vintages with a photo are listed, by name; the one without is not.
  await expect(row.getByRole("link")).toHaveCount(2);
  await expect(row.getByRole("link", { name: /Vintage Batch A \(2023\)/ })).toHaveAttribute("href", `/expressions/${id}/vintages/${vintages[0]}`);
  await expect(row.getByRole("link", { name: /Vintage Batch B \(2023\)/ })).toBeVisible();
  await expect(row.getByText("Batch C")).toHaveCount(0);
  await row.getByRole("link", { name: /Vintage Batch A/ }).click();
  await expect(page).toHaveURL(new RegExp(`/expressions/${id}/vintages/${vintages[0]}$`));
});

test("a label whose vintages have no photos shows no vintage row", async ({ page }) => {
  const { id } = await labelWithPhotos("No Vintage Row", 1);
  await query((sql) => sql`INSERT INTO expression_releases (expression_id, name, release_year) VALUES (${id}, 'Plain', 2020) RETURNING id`);
  await signIn(page);
  await page.goto(`/expressions/${id}`);
  await expect(page.getByRole("region", { name: "Vintage photos" })).toHaveCount(0);
});
