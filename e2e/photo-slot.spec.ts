import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/**
 * The one photo slot on the Add bottle page (phase 5A): ways in, the typing guard, the warnings, the right-click menu, and each
 * photo going where its tag says on Save. A link the server would check is mocked at the browser (the link guard rightly refuses
 * a local server); the saved bytes are a file staged on disk the way the stage route writes it.
 */

const UPLOADS = process.env.UPLOAD_DIR ?? "/data/uploads";
const ownerKey = (id: number | string) => createHash("sha256").update(String(id)).digest("hex").slice(0, 24);
let adminId: number;
let png: Buffer;
const stamp = () => Date.now().toString(36);

async function query<T extends Record<string, unknown>>(run: (sql: postgres.Sql) => Promise<T[]>): Promise<T[]> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

/** A staged photo on disk, and the stage route's answer for it (mocked in the browser). */
async function staged(): Promise<{ token: string; file: string; answer: { ok: true; token: string; previewUrl: string } }> {
  const token = randomUUID();
  const dir = path.join(UPLOADS, "staging");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${ownerKey(adminId)}.${token}.png`);
  await writeFile(file, png);
  return { token, file, answer: { ok: true, token, previewUrl: `/api/photos/stage?token=${token}` } };
}

/** A paste of an image, or of text, on the page (or on an element). */
async function paste(page: Page, what: { image?: true; text?: string }, selector = "body") {
  await page.evaluate(async ({ image, text, selector: target, base64 }) => {
    const data = new DataTransfer();
    if (image) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      data.items.add(new File([bytes], "pasted.png", { type: "image/png" }));
    }
    if (text !== undefined) data.setData("text/plain", text);
    const element = document.querySelector(target) ?? document.body;
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, { image: what.image, text: what.text, selector, base64: png.toString("base64") });
}

async function newLabel(page: Page, name: string) {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill(`Pursuit ${name}`);
  await page.getByRole("option", { name: `New label: Pursuit Spirits · ${name}` }).click();
  await page.getByRole("combobox", { name: /^Category/ }).first().click();
  await page.locator("[cmdk-input]").fill("Rye");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ hasText: /^Rye/ }).first().click();
  await page.getByLabel("Proof", { exact: true }).first().fill("100");
}

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  [{ id: adminId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM users WHERE username = 'admin'`)) as [{ id: number }];
  png = await sharp({ create: { width: 90, height: 120, channels: 3, background: "#aa5500" } }).png().toBuffer();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("pasting an image adds it, tagged for the label on a new label", async ({ page }) => {
  await newLabel(page, `Paste ${stamp()}`);
  await expect(page.getByRole("button", { name: "Add photo", exact: true })).toBeVisible();
  await paste(page, { image: true });
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add another photo" }).first()).toBeVisible();
  await expect(page.getByText("LABEL", { exact: true }).first()).toBeVisible();
  await paste(page, { image: true });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  // On a new label every photo is for the label; right-click moves one to the bottle.
  await expect(page.getByText("LABEL", { exact: true })).toHaveCount(2);
  await expect(page.getByText("BOTTLE", { exact: true })).toHaveCount(0);
});

test("pasting into a field adds nothing", async ({ page }) => {
  await newLabel(page, `Guard ${stamp()}`);
  await paste(page, { image: true }, "#expression-name");
  await paste(page, { text: "https://example.com/a.png" }, "#expression-name");
  await expect(page.getByRole("button", { name: "Add photo", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "First photo" })).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: /link|image/i })).toHaveCount(0);
});

test("a pasted link is checked once, shown, and saved with no second download", async ({ page }) => {
  const photo = await staged();
  let checks = 0;
  await page.route("**/api/photos/stage", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    checks += 1;
    return route.fulfill({ json: photo.answer });
  });
  const name = `Link ${stamp()}`;
  await newLabel(page, name);
  await paste(page, { text: "https://example.com/bottle.png\n" });
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  expect(checks).toBe(1);
  await page.getByRole("button", { name: "Save label and bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+(\?.*)?$/, { timeout: 20_000 });
  expect(page.url()).not.toContain("failed");
  expect(existsSync(photo.file)).toBe(false);
  const [label] = await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE name = ${name}`);
  expect(label?.photo_path).not.toBeNull();
});

test("a link that is not a photo says so, and pasted text that is not a link says that", async ({ page }) => {
  await page.route("**/api/photos/stage", (route) => route.request().method() === "POST" ? route.fulfill({ json: { ok: false, warning: "The link is a web page, not a photo." } }) : route.continue());
  await newLabel(page, `Warn ${stamp()}`);
  await paste(page, { text: "https://example.com/page" });
  await expect(page.getByRole("alert").filter({ hasText: "The link is a web page, not a photo." })).toBeVisible();
  await paste(page, { text: "just some words" });
  await expect(page.getByRole("alert").filter({ hasText: "That does not look like a link." })).toBeVisible();
  await expect(page.getByRole("img", { name: "First photo" })).toHaveCount(0);
});

test("a file chosen or dropped is added", async ({ page }) => {
  await newLabel(page, `Files ${stamp()}`);
  await page.getByLabel("Photo files").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await page.evaluate(({ base64 }) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], "dropped.png", { type: "image/png" }));
    const slot = document.querySelector('[aria-label="More photos"]')!.parentElement!;
    slot.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  }, { base64: png.toString("base64") });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await page.getByLabel("Photo files").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
  await expect(page.getByRole("alert").filter({ hasText: "The file is not an image." })).toBeVisible();
});

test("To bottle leaves the label without a photo, and the bottle gets it", async ({ page }) => {
  const name = `Bottle only ${stamp()}`;
  await newLabel(page, name);
  await paste(page, { image: true });
  await page.getByRole("img", { name: "First photo" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To bottle" }).click();
  await expect(page.getByText("BOTTLE", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save label and bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/(\d+)(\?.*)?$/, { timeout: 20_000 });
  const bottleId = Number(/\/bottles\/(\d+)/.exec(page.url())![1]);
  const [label] = await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE name = ${name}`);
  expect(label?.photo_path).toBeNull();
  const [row] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images WHERE bottle_id = ${bottleId}`);
  expect(row?.images).toBe(1);
});

test("a new label with two photos saves both on the label; the one made hero is the label's hero", async ({ page }) => {
  const name = `Two label photos ${stamp()}`;
  await newLabel(page, name);
  await paste(page, { image: true });
  await page.getByLabel("Photo files").setInputFiles(path.join(__dirname, "fixtures", "bottle.jpg"));
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await expect(page.getByText("LABEL", { exact: true })).toHaveCount(2);
  // Make the second (the file from disk) the hero of the label.
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  await page.getByRole("button", { name: "Save label and bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+(\?.*)?$/, { timeout: 20_000 });
  const rows = await query<{ file_path: string; is_hero: boolean }>((sql) => sql`
    SELECT p.file_path, p.is_hero FROM expression_photos p JOIN expressions e ON e.id = p.expression_id WHERE e.name = ${name} ORDER BY p.sort_order`);
  expect(rows).toHaveLength(2);
  expect(rows.filter((row) => row.is_hero)).toHaveLength(1);
  const widthOf = async (file: string) => (await sharp(path.join(UPLOADS, file)).metadata()).width;
  const jpg = (await sharp(path.join(__dirname, "fixtures", "bottle.jpg")).metadata()).width;
  expect(jpg).not.toBe((await sharp(png).metadata()).width);
  expect(await widthOf(rows.find((row) => row.is_hero)!.file_path)).toBe(jpg);
  const [label] = await query<{ photo_path: string }>((sql) => sql`SELECT photo_path FROM expressions WHERE name = ${name}`);
  expect(label?.photo_path).toBe(rows.find((row) => row.is_hero)!.file_path);
  const [bottle] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images bi JOIN bottles b ON b.id = bi.bottle_id JOIN expressions e ON e.id = b.expression_id WHERE e.name = ${name}`);
  expect(bottle?.images).toBe(0);
});

test("on a new label, one photo moved to the bottle goes to the bottle and the other to the label", async ({ page }) => {
  const name = `Split photos ${stamp()}`;
  await newLabel(page, name);
  await paste(page, { image: true });
  await paste(page, { image: true });
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To bottle" }).click();
  await expect(page.getByText("LABEL", { exact: true })).toHaveCount(1);
  await expect(page.getByText("BOTTLE", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Save label and bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+(\?.*)?$/, { timeout: 20_000 });
  const [labelRow] = await query<{ photos: number }>((sql) => sql`SELECT count(*)::int AS photos FROM expression_photos p JOIN expressions e ON e.id = p.expression_id WHERE e.name = ${name}`);
  const [bottleRow] = await query<{ images: number }>((sql) => sql`SELECT count(*)::int AS images FROM bottle_images bi JOIN bottles b ON b.id = bi.bottle_id JOIN expressions e ON e.id = b.expression_id WHERE e.name = ${name}`);
  expect(labelRow?.photos).toBe(1);
  expect(bottleRow?.images).toBe(1);
});

test("a chosen label: the first photo is for this bottle, and a failed upload still saves the bottle", async ({ page }) => {
  await page.route("**/api/bottles/*/images", (route) => route.fulfill({ json: { ok: false, error: "nope" } }));
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Pursuit");
  await search.press("Enter");
  await expect(page.getByText(/You have \d+ bottle/)).toBeVisible();
  await paste(page, { image: true });
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await expect(page.getByText("BOTTLE", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+\?photos=failed$/, { timeout: 20_000 });
});

test("the right-click menu says to press the keys where the browser has no clipboard API", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "isSecureContext", { value: false }));
  await newLabel(page, `Menu ${stamp()}`);
  await page.getByRole("button", { name: "Add photo", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /To paste, press (⌘V|Ctrl\+V)/ })).toBeVisible();
});

test("Save waits for a link that is still being checked, then saves its photo", async ({ page }) => {
  const photo = await staged();
  await page.route("**/api/photos/stage", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.fulfill({ json: photo.answer });
  });
  const name = `Slow ${stamp()}`;
  await newLabel(page, name);
  await paste(page, { text: "https://example.com/slow.png" });
  const save = page.getByRole("button", { name: "Save label and bottle" });
  await expect(page.getByText("Checking the link…")).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page).toHaveURL(/\/bottles\/\d+(\?.*)?$/, { timeout: 20_000 });
  const [label] = await query<{ photo_path: string | null }>((sql) => sql`SELECT photo_path FROM expressions WHERE name = ${name}`);
  expect(label?.photo_path).not.toBeNull();
});

test("a link that finishes after the label was left does not land on the next one", async ({ page }) => {
  const photo = await staged();
  // A label with no photos of its own, so any photo in the slot afterwards is the late link.
  const target = `Left target ${stamp()}`;
  await labelWithGallery(target, 0);
  await page.route("**/api/photos/stage", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return route.fulfill({ json: photo.answer });
  });
  await newLabel(page, `Left ${stamp()}`);
  await paste(page, { text: "https://example.com/late.png" });
  await page.getByRole("button", { name: "Back to search" }).click();
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill(target);
  // Enter takes whatever is first when it is pressed, which can be the results of an earlier query: wait for the first result to be this label.
  await expect(page.getByRole("option").first()).toContainText(target);
  await search.press("Enter");
  await expect(page.getByText(/None of this label on your shelf yet|You have \d+ bottle/).first()).toBeVisible();
  // Past the answer's arrival.
  await page.waitForTimeout(2000);
  await expect(page.getByRole("img", { name: "First photo" })).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: /link|image/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save bottle", exact: true })).toBeEnabled();
});

/** A label with two gallery photos (the first the hero) as files and rows, for the tests where a bottle is added to an existing label. */
async function labelWithGallery(name: string, photos = 2): Promise<{ id: number; files: string[]; photoIds: number[] }> {
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const [brand] = await query<{ id: number }>((sql) => sql`INSERT INTO brands (name, slug, owner_id) VALUES (${`Inherit ${name}`}, ${`inherit-${name.replace(/\W+/g, "-").toLowerCase()}`}, ${adminId}) RETURNING id`);
  const [category] = await query<{ id: number }>((sql) => sql`SELECT id FROM categories WHERE name = 'Bourbon' LIMIT 1`);
  const [label] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brand!.id}, ${category!.id}, ${name}, ${`inh-${name.replace(/\W+/g, "-").toLowerCase()}`}, ${adminId}) RETURNING id`);
  const files: string[] = [];
  const photoIds: number[] = [];
  for (let i = 0; i < photos; i++) {
    const file = `e2e-inh-${name.replace(/\W+/g, "")}-${i}.jpg`;
    const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 60 + i * 90, g: 100, b: 150 } } }).jpeg();
    await image.clone().toFile(path.join(UPLOADS, "bottles", file));
    await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
    files.push(file);
    const [row] = await query<{ id: number }>((sql) => sql`
      INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order) VALUES (${label!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}) RETURNING id`);
    photoIds.push(row!.id);
  }
  return { id: label!.id, files, photoIds };
}

async function chooseLabel(page: Page, name: string) {
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill(name);
  await expect(page.getByRole("option").first()).toContainText(name);
  await search.press("Enter");
  await expect(page.getByText(/None of this label on your shelf yet|You have \d+ bottle/).first()).toBeVisible({ timeout: 15_000 });
}

async function saveBottle(page: Page): Promise<number> {
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+(\?.*)?$/, { timeout: 20_000 });
  return Number(/\/bottles\/(\d+)/.exec(page.url())![1]);
}

const layoutOf = (bottle: number) => query<{ bottle_image_id: number | null; label_photo_id: number | null; position: number; hidden: boolean }>((sql) => sql`SELECT bottle_image_id, label_photo_id, position, hidden FROM bottle_photo_layout WHERE bottle_id = ${bottle} ORDER BY position`);
const cardOf = async (bottle: number) => (await query<{ thumb_path: string | null }>((sql) => sql`SELECT thumb_path FROM bottle_list WHERE id = ${bottle}`))[0]!.thumb_path;

test("on a chosen label the slot lists the label's photos, tagged label, with Hide for this bottle and no Remove", async ({ page }) => {
  const name = `Slot inherit ${stamp()}`;
  await labelWithGallery(name);
  await chooseLabel(page, name);
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await expect(page.getByText("LABEL", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Hide photo \d for this bottle$/ })).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(0);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Hide for this bottle" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Set as hero photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Remove" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /^To (bottle|label)$/ })).toHaveCount(0);
});

test("a new bottle on a chosen label with the slot untouched has no layout, so the default order", async ({ page }) => {
  const name = `Slot untouched ${stamp()}`;
  const label = await labelWithGallery(name);
  await chooseLabel(page, name);
  const bottle = await saveBottle(page);
  expect(await layoutOf(bottle)).toEqual([]);
  expect(await cardOf(bottle)).toBe(`bottles/thumbs/${label.files[0]}`);
});

test("hiding one of the label's photos saves it hidden on the new bottle and leaves the label's photos alone", async ({ page }) => {
  const name = `Slot hide ${stamp()}`;
  const label = await labelWithGallery(name);
  await chooseLabel(page, name);
  await page.getByRole("button", { name: "Hide photo 2 for this bottle" }).click();
  const tray = page.getByRole("region", { name: "Hidden photos" });
  await expect(tray.getByText("Hidden for this bottle (1)")).toBeVisible();
  await expect(page.getByRole("img", { name: "Photo 2" })).toHaveCount(0);
  const bottle = await saveBottle(page);
  const rows = await layoutOf(bottle);
  expect(rows.find((row) => row.hidden)?.label_photo_id).toBe(label.photoIds[1]);
  expect(rows.filter((row) => !row.hidden).map((row) => row.label_photo_id)).toEqual([label.photoIds[0]]);
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${label.id}`)).toHaveLength(2);
  await expect(page.getByRole("region", { name: "Hidden photos" }).getByText("Hidden for this bottle (1)")).toBeVisible();
});

test("making the label's second photo the hero saves it first, and the bottle's card shows it", async ({ page }) => {
  const name = `Slot hero ${stamp()}`;
  const label = await labelWithGallery(name);
  await chooseLabel(page, name);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  const bottle = await saveBottle(page);
  const rows = await layoutOf(bottle);
  expect(rows[0]?.label_photo_id).toBe(label.photoIds[1]);
  expect(await cardOf(bottle)).toBe(`bottles/thumbs/${label.files[1]}`);
});

test("a photo added to the slot goes first and is the bottle's hero; the label's follow with no layout rows", async ({ page }) => {
  const name = `Slot added ${stamp()}`;
  const label = await labelWithGallery(name);
  await chooseLabel(page, name);
  await paste(page, { image: true });
  // The new photo is the frame's first photo, tagged for the bottle; the label's two follow.
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await expect(page.getByText("BOTTLE", { exact: true })).toHaveCount(1);
  await expect(page.getByText("LABEL", { exact: true })).toHaveCount(2);
  const bottle = await saveBottle(page);
  expect(await layoutOf(bottle)).toEqual([]);
  const own = await query<{ thumb_path: string }>((sql) => sql`SELECT thumb_path FROM bottle_images WHERE bottle_id = ${bottle} AND is_primary`);
  expect(own).toHaveLength(1);
  expect(await cardOf(bottle)).toBe(own[0]!.thumb_path);
  // The label did not take the bottle's photo.
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${label.id}`)).toHaveLength(2);
});

test("a new photo placed after a label photo made the hero keeps that order on the new bottle", async ({ page }) => {
  const name = `Slot placed ${stamp()}`;
  const label = await labelWithGallery(name);
  await chooseLabel(page, name);
  await paste(page, { image: true });
  await page.getByRole("img", { name: "Photo 3" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  const bottle = await saveBottle(page);
  const rows = await layoutOf(bottle);
  expect(rows[0]?.label_photo_id).toBe(label.photoIds[1]);
  expect(rows[1]?.bottle_image_id).not.toBeNull();
  expect(await cardOf(bottle)).toBe(`bottles/thumbs/${label.files[1]}`);
});

test("an upload answered with a page instead of JSON still saves the bottle and says its photos failed", async ({ page }) => {
  const name = `Slot not json ${stamp()}`;
  await labelWithGallery(name, 0);
  // What a body-size rejection or a gateway error looks like: HTML, not the route's JSON.
  await page.route("**/api/bottles/*/images", (route) => route.fulfill({ status: 413, contentType: "text/html", body: "<html><body>Request Entity Too Large</body></html>" }));
  await chooseLabel(page, name);
  await paste(page, { image: true });
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+\?photos=failed$/, { timeout: 20_000 });
});


test("hidden photos have numbered accessible names, for the picture and for Show again", async ({ page }) => {
  const name = `Slot hidden names ${stamp()}`;
  await labelWithGallery(name);
  await chooseLabel(page, name);
  await page.getByRole("button", { name: "Hide photo 2 for this bottle" }).click();
  await page.getByRole("button", { name: "Hide photo 1 for this bottle" }).click();
  const tray = page.getByRole("region", { name: "Hidden photos" });
  for (const n of [1, 2]) {
    await expect(tray.getByRole("img", { name: `Hidden photo ${n}` })).toBeVisible();
    await expect(tray.getByRole("button", { name: `Hidden photo ${n}, show again` })).toBeVisible();
  }
});
