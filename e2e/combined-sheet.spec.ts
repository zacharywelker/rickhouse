import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase, RICH_BRAND, seedRichField } from "./support/tournament-field";

/**
 * The combined bottle and label sheet. So far: the photo slot's menu and tags (Task 7), run on the Add page with a chosen label,
 * because that is the page that has the slot today. The cases on stored photos (edit mode, a label that is read-only) come with the
 * sheet page.
 */

const UPLOADS = process.env.UPLOAD_DIR ?? "/data/uploads";
let png: Buffer;
let adminId: number;

async function query<T extends Record<string, unknown>>(run: (sql: postgres.Sql) => Promise<T[]>): Promise<T[]> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  [{ id: adminId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM users WHERE username = 'admin'`)) as [{ id: number }];
  png = await sharp({ create: { width: 90, height: 120, channels: 3, background: "#aa5500" } }).png().toBuffer();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

/** Two photos added on a chosen label: both start as bottle photos, the second one is "Photo 2". */
async function twoNewPhotos(page: Page) {
  await page.goto("/bottles/add?expression=1&look=new");
  const files = page.getByLabel("Photo files");
  await files.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await files.setInputFiles({ name: "b.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
}

const thumb = (page: Page, name: string) => page.getByRole("list", { name: "More photos" }).getByRole("listitem").filter({ has: page.getByRole("img", { name }) });

test("thumbnails carry LABEL and BOTTLE tags", async ({ page }) => {
  await twoNewPhotos(page);
  await expect(thumb(page, "Photo 2")).toContainText("BOTTLE");
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To label" }).click();
  await expect(thumb(page, "Photo 2").getByText("LABEL", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add another photo" }).first().getByText("BOTTLE", { exact: true })).toBeVisible();
});

test("right-clicking a photo added on this page offers Set as hero photo, To label, and Remove", async ({ page }) => {
  await twoNewPhotos(page);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Set as hero photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "To label" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Remove" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "To bottle" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Make hero|Attach to/ })).toHaveCount(0);
});

test("nothing under the photos is a Make hero button", async ({ page }) => {
  await twoNewPhotos(page);
  // The menu is portalled and closed, so any button found with the slot's photos is a button under them.
  await expect(page.getByRole("button", { name: /hero/i })).toHaveCount(0);
});

test("Shift+F10 on a thumbnail opens the same menu", async ({ page }) => {
  await twoNewPhotos(page);
  // Keyboard only: the menu opens for the focused thumbnail's own button.
  await page.getByRole("button", { name: "Remove photo 2" }).focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Set as hero photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "To label" })).toBeVisible();
});

test("the search still groups results and shows category counts", async ({ page }) => {
  // Labels in three categories (Bourbon, Rye, Single Malt) under the brand "Rh", on top of the one seeded label.
  await seedRichField();
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  const chips = page.getByRole("group", { name: "Category" });
  await expect(page.getByRole("group", { name: "Newest labels" })).toBeVisible();
  await expect(chips.getByRole("button", { name: /^All \d+$/ })).toBeVisible();
  // Typing a brand regroups the results under "Your labels" and counts them per category.
  await search.fill(RICH_BRAND);
  await expect(page.getByRole("group", { name: "Your labels" })).toBeVisible();
  const bourbon = chips.getByRole("button", { name: /^Bourbon \d+$/ });
  await expect(bourbon).toBeVisible();
  await expect(chips.getByRole("button", { name: /^Rye \d+$/ })).toBeVisible();
  // A category chip narrows the list and stays pressed.
  await bourbon.click();
  await expect(bourbon).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("option", { name: /Ivesham/ })).toBeHidden();
});


// ---------------------------------------------------------------------------
// Edit mode: /bottles/<id>/edit (the label collapsed, the bottle's tab selected)
// ---------------------------------------------------------------------------

const stamp = () => Date.now().toString(36);

/** A label with a proof of 90, `photos` stored label photos, and one bottle per pick name (the last is the newest). */
async function labelWithBottles(name: string, picks: string[], photos = 0) {
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const slug = name.replace(/\W+/g, "-").toLowerCase();
  const [brand] = await query<{ id: number }>((sql) => sql`INSERT INTO brands (name, slug, owner_id) VALUES (${`Edit ${name}`}, ${`edit-${slug}`}, ${adminId}) RETURNING id`);
  const [category] = await query<{ id: number }>((sql) => sql`SELECT id FROM categories WHERE name = 'Bourbon' LIMIT 1`);
  const [label] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expressions (brand_id, category_id, name, slug, owner_id, proof) VALUES (${brand!.id}, ${category!.id}, ${name}, ${`ed-${slug}`}, ${adminId}, 90) RETURNING id`);
  const photoIds: number[] = [];
  for (let i = 0; i < photos; i++) {
    const file = `e2e-edit-${slug}-${i}.jpg`;
    const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 60 + i * 90, g: 100, b: 150 } } }).jpeg();
    await image.clone().toFile(path.join(UPLOADS, "bottles", file));
    await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
    const [row] = await query<{ id: number }>((sql) => sql`
      INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order) VALUES (${label!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}) RETURNING id`);
    photoIds.push(row!.id);
  }
  const bottleIds: number[] = [];
  for (const pick of picks) {
    const [row] = await query<{ id: number }>((sql) => sql`
      INSERT INTO bottles (expression_id, owner_id, pick_name, price_paid) VALUES (${label!.id}, ${adminId}, ${pick}, 40) RETURNING id`);
    bottleIds.push(row!.id);
  }
  return { id: label!.id, bottleIds, photoIds };
}

const bottleRow = async (id: number) => (await query<{ price_paid: string | null; is_open: boolean; fill_pct: number; status: string }>((sql) => sql`SELECT price_paid::text, is_open, fill_pct, status FROM bottles WHERE id = ${id}`))[0]!;
const proofOf = async (id: number) => Number((await query<{ proof: string }>((sql) => sql`SELECT proof::text FROM expressions WHERE id = ${id}`))[0]!.proof);

test("Edit bottle opens with the label collapsed and the bottle's tab selected", async ({ page }) => {
  const label = await labelWithBottles(`Edit open ${stamp()}`, ["Pick A", "Pick B"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  await expect(page.getByRole("heading", { name: "Edit bottle" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The Label" })).toBeVisible();
  await expect(page.getByText("Shared by 2 bottles. A change here reaches all of them.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit label details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The Bottle" })).toBeVisible();
  await expect(page.getByText("Only this bottle: Pick A")).toBeVisible();
  await expect(page.getByRole("tab", { name: /Pick A/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /Pick B/ })).toHaveAttribute("aria-selected", "false");
  // Collapsed: the label's fields are not on the page.
  await expect(page.locator("#expression-name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save bottle", exact: true })).toBeVisible();
  // Another bottle's tab leads to its edit page.
  await page.getByRole("tab", { name: /Pick B/ }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${label.bottleIds[1]}/edit$`));
});

test("changing the price and pressing Save bottle saves it", async ({ page }) => {
  const label = await labelWithBottles(`Edit price ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByLabel("Price", { exact: true }).fill("71.5");
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(Number((await bottleRow(id)).price_paid)).toBe(71.5);
  // A save that touched only the bottle leaves the label alone.
  expect(await proofOf(label.id)).toBe(90);
});

test("the fuel gauge and Opened box reflect the bottle and save", async ({ page }) => {
  const label = await labelWithBottles(`Edit fuel ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await expect(gauge).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();
  await gauge.focus();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(gauge).toHaveAttribute("aria-valuenow", "50");
  await expect(page.getByLabel("Opened", { exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await bottleRow(id)).toMatchObject({ is_open: true, fill_pct: 50, status: "open" });
  await page.goto(`/bottles/${id}/edit`);
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "50");
  await expect(page.getByLabel("Opened", { exact: true })).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Status" })).toContainText("Open");
});

test("Edit label details opens the label and the button becomes Collapse label", async ({ page }) => {
  const label = await labelWithBottles(`Edit toggle ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  await page.getByRole("button", { name: "Edit label details" }).click();
  await expect(page.locator("#expression-name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse label" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit label details" })).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse label" }).click();
  await expect(page.locator("#expression-name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit label details" })).toBeVisible();
});

test("editing the label's proof makes the button Save and collapse label, and it saves the label only", async ({ page }) => {
  const label = await labelWithBottles(`Edit proof ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("button", { name: "Edit label details" }).click();
  await page.getByLabel("Proof", { exact: true }).first().fill("99");
  await expect(page.getByRole("button", { name: "Save and collapse label" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse label", exact: true })).toHaveCount(0);
  await expect(page.getByText("Edited", { exact: true })).toBeVisible();
  // The bar now names both.
  await expect(page.getByRole("button", { name: "Save label and bottle", exact: true })).toBeVisible();
  // A bottle edit made in the same session is not written by the label's own save.
  await page.getByLabel("Price", { exact: true }).fill("55.55");
  await page.getByRole("button", { name: "Save and collapse label" }).click();
  await expect(page.getByRole("button", { name: "Edit label details" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}/edit$`));
  expect(await proofOf(label.id)).toBe(99);
  expect(Number((await bottleRow(id)).price_paid)).toBe(40);
  // Still typed on the page, and still unsaved: the bar says only the bottle is left.
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue("55.55");
  await expect(page.getByRole("button", { name: "Save bottle", exact: true })).toBeVisible();
  await expect(page.getByText("Edited", { exact: true })).toHaveCount(0);
});

test("a failing label save keeps the label open with its error", async ({ page }) => {
  const label = await labelWithBottles(`Edit fail ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  await page.getByRole("button", { name: "Edit label details" }).click();
  await page.getByLabel("Proof", { exact: true }).first().fill("250");
  await page.getByRole("button", { name: "Save and collapse label" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.locator("#expression-name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save and collapse label" })).toBeVisible();
  expect(await proofOf(label.id)).toBe(90);
});

test("right-clicking a stored label photo offers Set as hero photo, To bottle, Hide for this bottle and Remove", async ({ page }) => {
  const label = await labelWithBottles(`Edit menu ${stamp()}`, ["Pick A"], 2);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  // The label is collapsed; its photos are in the slot all the same.
  await expect(page.locator("#expression-name")).toHaveCount(0);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  for (const item of ["Set as hero photo", "To bottle", "Hide for this bottle", "Remove"]) {
    await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  }
});

test("To bottle on a stored label photo moves it to the bottle on Save", async ({ page }) => {
  const label = await labelWithBottles(`Edit tobottle ${stamp()}`, ["Pick A"], 2);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To bottle" }).click();
  // The label's photo changed: the label is Edited and the bar names both.
  await expect(page.getByText("Edited", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save label and bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${label.id}`)).toHaveLength(1);
  expect(await query((sql) => sql`SELECT 1 FROM bottle_images WHERE bottle_id = ${id}`)).toHaveLength(1);
});

test("Remove on a stored label photo removes it on Save", async ({ page }) => {
  const label = await labelWithBottles(`Edit remove ${stamp()}`, ["Pick A"], 2);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  // Staged until Save.
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${label.id}`)).toHaveLength(2);
  await page.getByRole("button", { name: "Save label and bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${label.id}`)).toHaveLength(1);
  expect(await query((sql) => sql`SELECT 1 FROM bottle_images WHERE bottle_id = ${id}`)).toHaveLength(0);
});

test("hiding a label photo on a bottle whose vintage has a photo keeps the vintage photo's place in the saved layout", async ({ page }) => {
  const label = await labelWithBottles(`Edit vintage ${stamp()}`, ["Pick A"], 2);
  const id = label.bottleIds[0]!;
  // A vintage with its own photo (the label's first file reused), and the bottle is from it: default order is the vintage's photo, then the label's.
  const [photo] = await query<{ file_path: string; thumb_path: string }>((sql) => sql`SELECT file_path, thumb_path FROM expression_photos WHERE id = ${label.photoIds[0]!}`);
  const [release] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expression_releases (expression_id, name, photo_path, photo_thumb_path) VALUES (${label.id}, 'Batch V', ${photo!.file_path}, ${photo!.thumb_path}) RETURNING id`);
  await query((sql) => sql`UPDATE bottles SET release_id = ${release!.id} WHERE id = ${id}`);
  await page.goto(`/bottles/${id}/edit`);
  // The slot holds the label's two photos (the vintage's is not the slot's); hide the second and save.
  await page.getByRole("button", { name: "Hide photo 2 for this bottle" }).click();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  const rows = await query<{ release_id: number | null; label_photo_id: number | null; position: number; hidden: boolean }>((sql) => sql`SELECT release_id, label_photo_id, position, hidden FROM bottle_photo_layout WHERE bottle_id = ${id} ORDER BY position`);
  expect(rows).toEqual([
    { release_id: release!.id, label_photo_id: null, position: 0, hidden: false },
    { release_id: null, label_photo_id: label.photoIds[0], position: 1, hidden: false },
    { release_id: null, label_photo_id: label.photoIds[1], position: 2, hidden: true },
  ]);
});

test("Cancel on the edit page returns to the bottle's page", async ({ page }) => {
  const label = await labelWithBottles(`Edit cancel ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`));
});

// ---------------------------------------------------------------------------
// Edit label: /expressions/<id>/edit (the label open, no bottle picked), and Delete
// ---------------------------------------------------------------------------

/** A picture at the sheet's width, for the pull request, when E2E_SHOT_DIR names a folder. */
async function shot(page: Page, name: string) {
  if (!process.env.E2E_SHOT_DIR) return;
  await page.setViewportSize({ width: 864, height: 1000 });
  await page.screenshot({ path: `${process.env.E2E_SHOT_DIR}/${name}`, fullPage: true });
}
const tabsOf = (page: Page) => page.getByRole("tablist", { name: "Bottles of this label" });
const rowCount = async (table: "bottles" | "expressions", id: number) =>
  Number((await query<{ n: string }>((sql) => sql`SELECT count(*)::text AS n FROM ${sql(table)} WHERE id = ${id}`))[0]!.n);

test("Edit label opens the label with no bottle selected and lists its bottles as tabs", async ({ page }) => {
  const label = await labelWithBottles(`Edit page ${stamp()}`, ["Pick A", "Pick B"]);
  await page.goto(`/expressions/${label.id}/edit`);
  await expect(page.getByRole("heading", { name: "Edit label" })).toBeVisible();
  await expect(page.getByText("Shared by 2 bottles. A change here reaches all of them.")).toBeVisible();
  // The label is open: its fields and the sections below them are there, and it cannot be collapsed.
  await expect(page.locator("#expression-name")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Other / old names" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vintages" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Label approvals" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Collapse label|Edit label details/ })).toHaveCount(0);
  // No bottle is picked: both bottles are tabs, none selected, and there are no bottle rows.
  await expect(page.getByRole("heading", { name: "The Bottle" })).toBeVisible();
  await expect(tabsOf(page).getByRole("tab")).toHaveCount(2);
  await expect(tabsOf(page).getByRole("tab", { selected: true })).toHaveCount(0);
  await expect(page.getByText("Pick a bottle above to edit it, or add one. You can edit the label on its own.")).toBeVisible();
  await expect(page.getByLabel("Price", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save label", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete bottle" })).toHaveCount(0);
  await shot(page, "task-10-label-page.png");
  await tabsOf(page).getByRole("tab", { name: /Pick B/ }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${label.bottleIds[1]}/edit$`));
});

test("a label with no bottles shows only \"+ Add a bottle of this\" and no Delete bottle", async ({ page }) => {
  const label = await labelWithBottles(`Edit empty ${stamp()}`, []);
  await page.goto(`/expressions/${label.id}/edit`);
  await expect(tabsOf(page).getByRole("tab")).toHaveCount(0);
  await expect(tabsOf(page).getByRole("link", { name: "+ Add a bottle of this" })).toHaveAttribute("href", `/bottles/add?expression=${label.id}`);
  await expect(page.getByRole("button", { name: "Delete bottle" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete label" })).toBeVisible();
});

test("an older name added here saves with the label", async ({ page }) => {
  const label = await labelWithBottles(`Edit names ${stamp()}`, ["Pick A"]);
  await page.goto(`/expressions/${label.id}/edit`);
  await page.getByRole("button", { name: "Add an older name" }).click();
  await page.getByLabel("Name", { exact: true }).last().fill("Old Grand Name");
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/expressions/${label.id}$`));
  const names = await query<{ name: string }>((sql) => sql`SELECT name FROM expression_names WHERE expression_id = ${label.id}`);
  expect(names.map((n) => n.name)).toEqual(["Old Grand Name"]);
});

test("a vintage added in the open label saves, and removing one asks first (releaseImpact warning)", async ({ page }) => {
  const label = await labelWithBottles(`Edit vintages ${stamp()}`, ["Pick A"]);
  const [release] = await query<{ id: number }>((sql) => sql`INSERT INTO expression_releases (expression_id, name, release_year) VALUES (${label.id}, 'Spring Batch', 2020) RETURNING id`);
  await query((sql) => sql`UPDATE bottles SET release_id = ${release!.id} WHERE id = ${label.bottleIds[0]!} RETURNING id`);
  await page.goto(`/expressions/${label.id}/edit`);
  await page.getByRole("button", { name: "Add a vintage" }).click();
  await page.getByLabel("Name", { exact: true }).last().fill("Fall Batch");
  // Removing the vintage a bottle is on asks first; Keep it leaves it.
  await page.getByRole("button", { name: "Remove Spring Batch" }).click();
  await expect(page.getByRole("dialog")).toContainText("1 bottle");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByRole("button", { name: "Remove Spring Batch" })).toBeVisible();
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/expressions/${label.id}$`));
  const names = await query<{ name: string }>((sql) => sql`SELECT name FROM expression_releases WHERE expression_id = ${label.id} ORDER BY name`);
  expect(names.map((n) => n.name)).toEqual(["Fall Batch", "Spring Batch"]);
});

test("Delete label on a label with bottles shows the blocked message and a Close button", async ({ page }) => {
  const label = await labelWithBottles(`Edit blocked ${stamp()}`, ["Pick A", "Pick B"]);
  await page.goto(`/expressions/${label.id}/edit`);
  await page.getByRole("button", { name: "Delete label" }).click();
  const bar = page.getByRole("alert").filter({ hasText: "This label still has 2 bottles. Move or delete them first." });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: "Yes, delete the label" })).toHaveCount(0);
  await shot(page, "task-10-delete-blocked.png");
  await bar.getByRole("button", { name: "Close" }).click();
  await expect(bar).toHaveCount(0);
  expect(await rowCount("expressions", label.id)).toBe(1);
});

test("Delete label on an empty label asks, then deletes", async ({ page }) => {
  const label = await labelWithBottles(`Edit gone ${stamp()}`, []);
  await page.goto(`/expressions/${label.id}/edit`);
  await page.getByRole("button", { name: "Delete label" }).click();
  await expect(page.getByText("Delete this label? This cannot be undone.")).toBeVisible();
  // Keep it leaves the label alone.
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByText("Delete this label? This cannot be undone.")).toHaveCount(0);
  expect(await rowCount("expressions", label.id)).toBe(1);
  await page.getByRole("button", { name: "Delete label" }).click();
  await page.getByRole("button", { name: "Yes, delete the label" }).click();
  await expect(page).toHaveURL(/\/expressions$/);
  expect(await rowCount("expressions", label.id)).toBe(0);
});

test("Delete bottle asks with the tasting-notes copy, then deletes and the label stays", async ({ page }) => {
  const label = await labelWithBottles(`Edit bottle gone ${stamp()}`, ["Pick A", "Pick B"]);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  // Not offered on the label page's no-bottle state, and neither delete is offered on Add.
  await page.goto(`/expressions/${label.id}/edit`);
  await expect(page.getByRole("button", { name: "Delete bottle" })).toHaveCount(0);
  await page.goto("/bottles/add?look=new");
  await expect(page.getByRole("button", { name: /^Delete (bottle|label)$/ })).toHaveCount(0);
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("button", { name: "Delete bottle" }).click();
  await expect(page.getByText("Delete Pick A? This removes the bottle and its photos and pour log for good. Its tasting notes stay on the label.")).toBeVisible();
  await shot(page, "task-10-delete-bottle.png");
  await page.getByRole("button", { name: "Yes, delete the bottle" }).click();
  // Where the old Delete button went.
  await expect(page).toHaveURL(/\/bottles$/);
  expect(await rowCount("bottles", id)).toBe(0);
  expect(await rowCount("expressions", label.id)).toBe(1);
  expect(await rowCount("bottles", label.bottleIds[1]!)).toBe(1);
});

// A label save writes the older names and vintages it is sent, so a save that did not mean to touch them must not send them.
async function labelWithNameAndVintage(title: string) {
  const label = await labelWithBottles(`${title} ${stamp()}`, ["Pick A"]);
  await query((sql) => sql`INSERT INTO expression_names (expression_id, name, position) VALUES (${label.id}, 'Keeper Name', 0) RETURNING id`);
  await query((sql) => sql`INSERT INTO expression_releases (expression_id, name, release_year) VALUES (${label.id}, 'Keeper Batch', 2021) RETURNING id`);
  return label;
}
async function keepers(id: number) {
  const names = await query<{ name: string }>((sql) => sql`SELECT name FROM expression_names WHERE expression_id = ${id}`);
  const batches = await query<{ name: string }>((sql) => sql`SELECT name FROM expression_releases WHERE expression_id = ${id}`);
  return { names: names.map((n) => n.name), batches: batches.map((n) => n.name) };
}
const KEPT = { names: ["Keeper Name"], batches: ["Keeper Batch"] };

test("saving the bottle with the label collapsed leaves the label's older names and vintages alone", async ({ page }) => {
  const label = await labelWithNameAndVintage("Keep collapsed");
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByLabel("Price", { exact: true }).fill("61");
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`));
  expect(Number((await bottleRow(id)).price_paid)).toBe(61);
  expect(await keepers(label.id)).toEqual(KEPT);
});

test("Save and collapse label on a bottle's page keeps the older names and vintages and saves the proof", async ({ page }) => {
  const label = await labelWithNameAndVintage("Keep open");
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  await page.getByRole("button", { name: "Edit label details" }).click();
  await expect(page.getByLabel("Name", { exact: true }).first()).toBeVisible();
  await page.getByLabel("Proof", { exact: true }).first().fill("97");
  await page.getByRole("button", { name: "Save and collapse label" }).click();
  await expect(page.getByRole("button", { name: "Edit label details" })).toBeVisible();
  expect(await proofOf(label.id)).toBe(97);
  expect(await keepers(label.id)).toEqual(KEPT);
});

test("Save label with the older name and vintage untouched keeps both", async ({ page }) => {
  const label = await labelWithNameAndVintage("Keep label page");
  await page.goto(`/expressions/${label.id}/edit`);
  await expect(page.getByRole("button", { name: "Remove Keeper Name" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Keeper Batch" })).toBeVisible();
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/expressions/${label.id}$`));
  expect(await keepers(label.id)).toEqual(KEPT);
});

// ---------------------------------------------------------------------------
// Change label: moving a bottle to another label
// ---------------------------------------------------------------------------

/** On the bottle's edit page: Change label, search for the target by its (unique) name, pick it. */
async function startMove(page: Page, bottleId: number, target: string) {
  await page.goto(`/bottles/${bottleId}/edit`);
  await page.getByRole("button", { name: "Change label" }).click();
  await page.getByRole("combobox", { name: "Find the label" }).fill(target);
  await page.getByRole("option", { name: new RegExp(target) }).first().click();
  // The target loads after the click: what is typed before the banner is not "after Change label".
  await expect(page.getByText(/^Moving this bottle from/)).toBeVisible();
}

test("Change label opens the search, picking another label shows the move banner and Move and save bottle", async ({ page }) => {
  const from = await labelWithBottles(`Move from ${stamp()}`, ["Pick A"]);
  const target = `Double Oak Rye ${stamp()}`;
  await labelWithBottles(target, ["Rye One", "Rye Two"]);
  // Not offered on the label page, and not on Add.
  await page.goto(`/expressions/${from.id}/edit`);
  await expect(page.getByRole("button", { name: "Change label" })).toHaveCount(0);
  await page.goto("/bottles/add?look=new");
  await expect(page.getByRole("button", { name: "Change label" })).toHaveCount(0);
  await startMove(page, from.bottleIds[0]!, target);
  await expect(page.getByText(/^Moving this bottle from .+ to .+\. Nothing is saved until you press Save\. Its tasting notes and tournament entries move with it, blank specs follow the new label, and the label version resets\.$/)).toBeVisible();
  await expect(page.getByText("The label this bottle is moving to. It has 2 bottles.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Move and save bottle", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Move and save bottle" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit label details" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete label" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete bottle" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change label" })).toHaveCount(0);
  await expect(tabsOf(page).getByRole("tab")).toHaveCount(3);
  await expect(tabsOf(page).getByRole("tab", { name: /Pick A/ })).toContainText("Moving here");
  await expect(page.getByRole("tab", { name: /Rye One/ })).toHaveAttribute("aria-selected", "false");
  await shot(page, "task-11-moving.png");
});

test("Undo move restores the original label", async ({ page }) => {
  const from = await labelWithBottles(`Undo from ${stamp()}`, ["Pick A"]);
  const target = `Undo Target ${stamp()}`;
  await labelWithBottles(target, ["Rye One"]);
  await startMove(page, from.bottleIds[0]!, target);
  await page.getByRole("button", { name: "Undo move" }).click();
  await expect(page.getByText(/^Moving this bottle from/)).toHaveCount(0);
  await expect(page.getByText("Shared by 1 bottle. A change here reaches it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save bottle", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change label" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Pick A/ })).toHaveAttribute("aria-selected", "true");
  // Cancel while moving is an Undo too: it does not leave the page.
  await page.getByRole("button", { name: "Change label" }).click();
  await page.getByRole("combobox", { name: "Find the label" }).fill(target);
  await page.getByRole("option", { name: new RegExp(target) }).first().click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${from.bottleIds[0]}/edit$`));
  await expect(page.getByRole("button", { name: "Save bottle", exact: true })).toBeVisible();
  // Picking the bottle's own label only closes the panel, with a note.
  await page.getByRole("button", { name: "Change label" }).click();
  await page.getByRole("combobox", { name: "Find the label" }).fill(`Undo from`);
  await page.getByRole("option", { name: /Undo from/ }).first().click();
  await expect(page.getByText("This bottle is already on that label.")).toBeVisible();
  await expect(page.getByText(/^Moving this bottle from/)).toHaveCount(0);
});

test("saving the move: the bottle is on the new label, its tasting note moved with it, the old label still lists its other bottles", async ({ page }) => {
  const from = await labelWithBottles(`Save from ${stamp()}`, ["Pick A", "Pick B"]);
  const target = `Save Target ${stamp()}`;
  const to = await labelWithBottles(target, ["Rye One"]);
  const id = from.bottleIds[0]!;
  await query((sql) => sql`INSERT INTO tasting_notes (owner_id, expression_id, bottle_id, tasted_on, rating) VALUES (${adminId}, ${from.id}, ${id}, '2026-01-02', 8)`);
  await startMove(page, id, target);
  await page.getByRole("button", { name: "Move and save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect((await query<{ expression_id: number }>((sql) => sql`SELECT expression_id FROM bottles WHERE id = ${id}`))[0]!.expression_id).toBe(to.id);
  expect((await query<{ expression_id: number }>((sql) => sql`SELECT expression_id FROM tasting_notes WHERE bottle_id = ${id}`))[0]!.expression_id).toBe(to.id);
  expect((await query<{ id: number }>((sql) => sql`SELECT id FROM bottles WHERE expression_id = ${from.id}`)).map((r) => r.id)).toEqual([from.bottleIds[1]]);
  // The target label itself was not edited.
  expect(await proofOf(to.id)).toBe(90);
});

test("label photos are read-only while moving", async ({ page }) => {
  const from = await labelWithBottles(`Ro from ${stamp()}`, ["Pick A"]);
  const target = `Ro Target ${stamp()}`;
  await labelWithBottles(target, ["Rye One"], 2);
  await startMove(page, from.bottleIds[0]!, target);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "To bottle" })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: "Remove" })).toBeDisabled();
  // Hero, hide and order are not saved by a move, so they wait for the save.
  for (const item of ["Set as hero photo", "Hide for this bottle"]) {
    await expect(page.getByRole("menuitem", { name: item })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: item })).toHaveAttribute("title", "Available after you save the move");
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Hide photo 2 for this bottle" })).toBeDisabled();
});

test("Undo move keeps what was edited after Change label, and puts the label's photos back", async ({ page }) => {
  const from = await labelWithBottles(`Keep edits ${stamp()}`, ["Pick A"], 2);
  const target = `Keep Edits Target ${stamp()}`;
  await labelWithBottles(target, ["Rye One"], 1);
  await startMove(page, from.bottleIds[0]!, target);
  await page.getByLabel("Price", { exact: true }).fill("88.25");
  await page.getByRole("button", { name: "Undo move" }).click();
  await expect(page.getByText(/^Moving this bottle from/)).toHaveCount(0);
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue("88.25");
  // The old label's two photos are back in the slot.
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
});

test("moving a bottle that has a vintage saves it with no vintage and no layout of the old one", async ({ page }) => {
  const from = await labelWithBottles(`Vint from ${stamp()}`, ["Pick A"], 2);
  const target = `Vint Target ${stamp()}`;
  await labelWithBottles(target, ["Rye One"], 1);
  const id = from.bottleIds[0]!;
  const [photo] = await query<{ file_path: string; thumb_path: string }>((sql) => sql`SELECT file_path, thumb_path FROM expression_photos WHERE id = ${from.photoIds[0]!}`);
  const [release] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expression_releases (expression_id, name, photo_path, photo_thumb_path) VALUES (${from.id}, 'Batch V', ${photo!.file_path}, ${photo!.thumb_path}) RETURNING id`);
  await query((sql) => sql`UPDATE bottles SET release_id = ${release!.id} WHERE id = ${id}`);
  await query((sql) => sql`INSERT INTO bottle_photo_layout (bottle_id, release_id, position, hidden) VALUES (${id}, ${release!.id}, 0, false)`);
  await startMove(page, id, target);
  await page.getByRole("button", { name: "Move and save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect((await query<{ release_id: number | null }>((sql) => sql`SELECT release_id FROM bottles WHERE id = ${id}`))[0]!.release_id).toBeNull();
  expect(await query((sql) => sql`SELECT 1 FROM bottle_photo_layout WHERE bottle_id = ${id} AND release_id IS NOT NULL`)).toHaveLength(0);
});

test("moving a bottle leaves the old label's photos, files and other bottles alone, and the bottle shows the new label's photos", async ({ page }) => {
  const from = await labelWithBottles(`Keep from ${stamp()}`, ["Pick A", "Pick B"], 2);
  const target = `Keep Target ${stamp()}`;
  const to = await labelWithBottles(target, ["Rye One"], 3);
  const id = from.bottleIds[0]!;
  await startMove(page, id, target);
  // The slot shows the target's three photos, not the old label's two.
  await expect(page.getByRole("img", { name: "Photo 3" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Photo 4" })).toHaveCount(0);
  await page.getByRole("button", { name: "Move and save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  const oldRows = await query<{ id: number; file_path: string }>((sql) => sql`SELECT id, file_path FROM expression_photos WHERE expression_id = ${from.id} ORDER BY id`);
  expect(oldRows.map((r) => r.id)).toEqual(from.photoIds);
  for (const row of oldRows) expect(existsSync(path.join(UPLOADS, row.file_path))).toBe(true);
  expect(await query((sql) => sql`SELECT 1 FROM expression_photos WHERE expression_id = ${to.id}`)).toHaveLength(3);
  // The old label's photos were not hidden or reordered for the bottle either: the bottle has no saved layout of the old label's photos.
  expect(await query((sql) => sql`SELECT 1 FROM bottle_photo_layout WHERE bottle_id = ${id} AND label_photo_id = ANY(${from.photoIds})`)).toHaveLength(0);
  // The bottle's page shows the new label's photos.
  await page.goto(`/bottles/${id}/edit`);
  await expect(page.getByRole("img", { name: "Photo 3" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Photo 4" })).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Add a bottle of a label, and the unsaved-changes guard on the tab strip (Task 12)
// ---------------------------------------------------------------------------

/** The edit sheet's tab strip asks before it drops typing; the add sheet's does too. */
const tabs = (page: Page) => page.getByRole("tablist", { name: "Bottles of this label" });

/** Price is a row opened from an "Add Price" chip on a new bottle; a stored bottle with a price shows it. */
async function typePrice(page: Page, value: string) {
  const add = page.getByRole("button", { name: "Add Price", exact: true });
  if (await add.count()) await add.click();
  await page.getByLabel("Price", { exact: true }).fill(value);
}

test("\"+ Add a bottle of this\" opens the add page with the label collapsed and a New bottle tab", async ({ page }) => {
  const label = await labelWithBottles(`Add tab ${stamp()}`, ["Pick A", "Pick B"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  // The add page is the sheet look (the suite's sign-in stored the old one).
  await page.evaluate(() => window.localStorage.removeItem("rickhouse.newLook"));
  await page.getByRole("link", { name: "+ Add a bottle of this" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/add\\?expression=${label.id}$`));
  await expect(page.getByRole("tab", { name: /New bottle/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /Pick A/ })).toHaveAttribute("aria-selected", "false");
  await expect(tabs(page).getByRole("tab")).toHaveCount(3);
  // The label is collapsed: its summary, not its fields.
  await expect(page.getByText("Add tab", { exact: false }).first()).toBeVisible();
  await expect(page.locator("#expression-name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save bottle", exact: true })).toBeVisible();
  // Another bottle's tab opens its edit page, with nothing typed so nothing asked.
  await page.getByRole("tab", { name: /Pick B/ }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${label.bottleIds[1]}/edit$`));
});

test("saving a new bottle lands on its edit page", async ({ page }) => {
  const label = await labelWithBottles(`Add save ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/add?expression=${label.id}&look=new`);
  await expect(page.getByRole("tab", { name: /New bottle/ })).toBeVisible();
  await typePrice(page, "33");
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  // As every add has: the new bottle's own page, which has its Edit button (Ruling 7 keeps this destination).
  await expect(page).toHaveURL(/\/bottles\/\d+$/, { timeout: 20_000 });
  const id = Number(page.url().split("/").pop());
  expect(label.bottleIds).not.toContain(id);
  const [row] = await query<{ expression_id: number; price_paid: string }>((sql) => sql`SELECT expression_id, price_paid::text FROM bottles WHERE id = ${id}`);
  expect(row!.expression_id).toBe(label.id);
  expect(Number(row!.price_paid)).toBe(33);
  // Its edit page lists it among the label's bottles, selected.
  await page.goto(`/bottles/${id}/edit`);
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
});

test("typing in a bottle then clicking another tab asks; Stay keeps the typing", async ({ page }) => {
  const label = await labelWithBottles(`Guard stay ${stamp()}`, ["Pick A", "Pick B"]);
  const [a, b] = label.bottleIds as [number, number];
  await page.goto(`/bottles/${a}/edit`);
  await page.getByLabel("Price", { exact: true }).fill("88");
  await page.getByRole("tab", { name: /Pick B/ }).click();
  const prompt = page.getByRole("alertdialog");
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole("button", { name: "Save and switch" })).toBeVisible();
  await expect(prompt.getByRole("button", { name: "Discard and switch" })).toBeVisible();
  await prompt.getByRole("button", { name: "Stay" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/bottles/${a}/edit$`));
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue(/^88(\.00)?$/);
  // Discard and switch drops it: B opens and A is unchanged.
  await page.getByRole("tab", { name: /Pick B/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard and switch" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${b}/edit$`));
  expect(Number((await bottleRow(a)).price_paid)).toBe(40);
});

test("typing back to what a field was is not a change: the tab switches with no question", async ({ page }) => {
  const label = await labelWithBottles(`Guard clean ${stamp()}`, ["Pick A", "Pick B"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  const price = page.getByLabel("Price", { exact: true });
  await price.fill("12");
  await price.fill("40");
  await page.getByRole("tab", { name: /Pick B/ }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${label.bottleIds[1]}/edit$`));
});

test("Save and switch saves then switches", async ({ page }) => {
  const label = await labelWithBottles(`Guard save ${stamp()}`, ["Pick A", "Pick B"]);
  const [a, b] = label.bottleIds as [number, number];
  await page.goto(`/bottles/${a}/edit`);
  await page.getByLabel("Price", { exact: true }).fill("77");
  await page.getByRole("tab", { name: /Pick B/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Save and switch" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${b}/edit$`), { timeout: 20_000 });
  expect(Number((await bottleRow(a)).price_paid)).toBe(77);
});

test("typing in the add sheet then clicking a bottle's tab asks too", async ({ page }) => {
  const label = await labelWithBottles(`Guard add ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/add?expression=${label.id}&look=new`);
  await typePrice(page, "21");
  await page.getByRole("tab", { name: /Pick A/ }).click();
  const prompt = page.getByRole("alertdialog");
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Stay" }).click();
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue(/^21(\.00)?$/);
  // Save and switch on the add sheet saves the new bottle, then opens the one clicked.
  await page.getByRole("tab", { name: /Pick A/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Save and switch" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${label.bottleIds[0]}/edit$`), { timeout: 20_000 });
  const rows = await query<{ n: string }>((sql) => sql`SELECT count(*)::text AS n FROM bottles WHERE expression_id = ${label.id}`);
  expect(Number(rows[0]!.n)).toBe(2);
});

test("typing in the add sheet, then opening or closing the label's form, still asks before a tab drops it", async ({ page }) => {
  const label = await labelWithBottles(`Guard form ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/add?expression=${label.id}&look=new`);
  await typePrice(page, "19");
  // Opening the label's form: the typing is still unsaved.
  await page.getByRole("button", { name: "Edit label details" }).click();
  await page.getByRole("tab", { name: /Pick A/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stay" }).click();
  // Closing it again must not make what was typed the new starting point.
  await page.getByRole("button", { name: "Keep the label as it was" }).click();
  await page.getByRole("tab", { name: /Pick A/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stay" }).click();
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue(/^19(\.00)?$/);
});

test("changing the fuel gauge counts as an unsaved change on the edit sheet", async ({ page }) => {
  const label = await labelWithBottles(`Guard gauge ${stamp()}`, ["Pick A", "Pick B"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  await page.getByLabel("Opened", { exact: true }).check();
  await page.getByRole("tab", { name: /Pick B/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
});

/** The photo slot's add button sits between the "The Label" heading and the "The Bottle" heading: in the label zone. */
async function slotIsInLabelZone(page: Page) {
  const y = async (loc: ReturnType<Page["locator"]>) => (await loc.first().boundingBox())!.y;
  const slotY = await y(page.getByRole("button", { name: /^Add (another )?photo$/ }));
  expect(slotY).toBeGreaterThan(await y(page.getByRole("heading", { name: "The Label" })));
  expect(slotY).toBeLessThan(await y(page.getByRole("heading", { name: "The Bottle" })));
  await expect(page.getByRole("heading", { name: "Photos", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Add (another )?photo$/ })).toHaveCount(1);
}

test("on the add page the one photo slot is in the label zone, for a chosen label and for a new one", async ({ page }) => {
  const label = await labelWithBottles(`Add zone ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/add?expression=${label.id}&look=new`);
  await expect(page.getByRole("tab", { name: /New bottle/ })).toBeVisible();
  await slotIsInLabelZone(page);
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill(`zone ${stamp()}`);
  await page.getByRole("option", { name: /^New label:/ }).click();
  await expect(page.getByRole("heading", { name: "The Bottle" })).toBeVisible();
  await slotIsInLabelZone(page);
});

// ---------------------------------------------------------------------------
// Change label with unsaved label edits: asks before the move starts
// ---------------------------------------------------------------------------

async function editProofThenChangeLabel(page: Page, stampName: string) {
  const from = await labelWithBottles(`${stampName} ${stamp()}`, ["Pick A"]);
  const target = `${stampName} Target ${stamp()}`;
  await labelWithBottles(target, ["Rye One"]);
  await page.goto(`/bottles/${from.bottleIds[0]}/edit`);
  await page.getByRole("button", { name: "Edit label details" }).click();
  await page.getByLabel("Proof", { exact: true }).first().fill("77");
  await page.getByRole("button", { name: "Change label" }).click();
  return { from, target };
}

test("Change label with an edited label asks first; Stay keeps the edit and starts no move", async ({ page }) => {
  await editProofThenChangeLabel(page, "Cl stay");
  const prompt = page.getByRole("alertdialog");
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole("button", { name: "Save label and continue" })).toBeVisible();
  await expect(prompt.getByRole("button", { name: "Discard and continue" })).toBeVisible();
  await prompt.getByRole("button", { name: "Stay" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Find the label" })).toHaveCount(0);
  await expect(page.getByLabel("Proof", { exact: true }).first()).toHaveValue(/^77/);
});

test("Change label, Discard and continue drops the label edit and starts the move", async ({ page }) => {
  const { from, target } = await editProofThenChangeLabel(page, "Cl discard");
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard and continue" }).click();
  await page.getByRole("combobox", { name: "Find the label" }).fill(target);
  await page.getByRole("option", { name: new RegExp(target) }).first().click();
  await expect(page.getByText(/^Moving this bottle from/)).toBeVisible();
  // Undo goes back to the label as stored: the dropped edit does not come back.
  await page.getByRole("button", { name: "Undo move" }).click();
  await page.getByRole("button", { name: "Edit label details" }).click();
  await expect(page.getByLabel("Proof", { exact: true }).first()).toHaveValue("90");
  expect(await proofOf(from.id)).toBe(90);
});

test("Change label, Save label and continue saves the label's proof, then the move starts", async ({ page }) => {
  const { from, target } = await editProofThenChangeLabel(page, "Cl save");
  await page.getByRole("alertdialog").getByRole("button", { name: "Save label and continue" }).click();
  await page.getByRole("combobox", { name: "Find the label" }).fill(target);
  await page.getByRole("option", { name: new RegExp(target) }).first().click();
  await expect(page.getByText(/^Moving this bottle from/)).toBeVisible();
  expect(await proofOf(from.id)).toBe(77);
});

test("Change label with a clean label starts the move at once", async ({ page }) => {
  const from = await labelWithBottles(`Cl clean ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/${from.bottleIds[0]}/edit`);
  await page.getByRole("button", { name: "Change label" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Find the label" })).toBeVisible();
});

test("Discard and continue keeps a stored own photo that was staged To label: it survives Move and save", async ({ page }) => {
  const from = await labelWithBottles(`Own keep ${stamp()}`, ["Pick A"]);
  const target = `Own Keep Target ${stamp()}`;
  await labelWithBottles(target, ["Rye One"]);
  const id = from.bottleIds[0]!;
  const file = `e2e-own-${stamp()}.jpg`;
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 30, g: 120, b: 60 } } }).jpeg();
  await image.clone().toFile(path.join(UPLOADS, "bottles", file));
  await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
  await query((sql) => sql`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES (${id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, true)`);
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("img", { name: "First photo" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To label" }).click();
  await page.getByRole("button", { name: "Change label" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard and continue" }).click();
  await page.getByRole("combobox", { name: "Find the label" }).fill(target);
  await page.getByRole("option", { name: new RegExp(target) }).first().click();
  await expect(page.getByText(/^Moving this bottle from/)).toBeVisible();
  await page.getByRole("button", { name: "Move and save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await query((sql) => sql`SELECT 1 FROM bottle_images WHERE bottle_id = ${id}`)).toHaveLength(1);
  expect(existsSync(path.join(UPLOADS, "bottles", file))).toBe(true);
});

test("a photo added on the label-only page goes to the label and is saved with it", async ({ page }) => {
  const label = await labelWithBottles(`Label photo ${stamp()}`, ["Pick A"], 1);
  await page.goto(`/expressions/${label.id}/edit`);
  await page.getByLabel("Photo files").setInputFiles({ name: "new.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await page.getByRole("button", { name: /^Save label/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/expressions/${label.id}(\\?.*)?$`), { timeout: 20_000 });
  const rows = await query<{ file_path: string }>((sql) => sql`SELECT file_path FROM expression_photos WHERE expression_id = ${label.id}`);
  expect(rows).toHaveLength(2);
  for (const row of rows) expect(existsSync(path.join(UPLOADS, row.file_path))).toBe(true);
  await page.goto(`/expressions/${label.id}/edit`);
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
});

test("the bottle's Label Version lists the label's older names: choosing one saves it, clearing it saves none", async ({ page }) => {
  const label = await labelWithBottles(`Version pick ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  const [name] = await query<{ id: number }>((sql) => sql`INSERT INTO expression_names (expression_id, name) VALUES (${label.id}, 'Old Style Name') RETURNING id`);
  const version = async () => (await query<{ expression_name_id: number | null }>((sql) => sql`SELECT expression_name_id FROM bottles WHERE id = ${id}`))[0]!.expression_name_id;
  await page.goto(`/bottles/${id}/edit`);
  const field = page.getByLabel("Label Version");
  await expect(field).toBeVisible();
  await expect(field.locator("option", { hasText: "Old Style Name" })).toHaveCount(1);
  // Chosen again until it holds: a choice made before the page has hydrated is reset by it.
  await expect(async () => {
    await field.selectOption({ label: "Old Style Name" });
    await expect(field).toHaveValue(String(name!.id), { timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await version()).toBe(name!.id);
  await page.goto(`/bottles/${id}/edit`);
  await expect(page.getByLabel("Label Version")).toHaveValue(String(name!.id));
  await expect(async () => {
    await page.getByLabel("Label Version").selectOption({ label: "Current name" });
    await expect(page.getByLabel("Label Version")).toHaveValue("", { timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await version()).toBeNull();
});

test("the Add sheet for a chosen label offers the label's older names as Label Version", async ({ page }) => {
  const label = await labelWithBottles(`Version add ${stamp()}`, ["Pick A"]);
  await query((sql) => sql`INSERT INTO expression_names (expression_id, name) VALUES (${label.id}, 'Add Old Name')`);
  await page.goto(`/bottles/add?expression=${label.id}&look=new`);
  await expect(page.getByLabel("Label Version").locator("option", { hasText: "Add Old Name" })).toHaveCount(1);
});

test("a photo added to a bottle that has its own photo and made the hero is the hero after Save", async ({ page }) => {
  const label = await labelWithBottles(`New hero ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  const file = `e2e-hero-${stamp()}.jpg`;
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: 120, g: 30, b: 60 } } }).jpeg();
  await image.clone().toFile(path.join(UPLOADS, "bottles", file));
  await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
  const [old] = await query<{ id: number }>((sql) => sql`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES (${id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, true) RETURNING id`);
  await page.goto(`/bottles/${id}/edit`);
  await page.getByLabel("Photo files").setInputFiles({ name: "hero.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  const own = await query<{ id: number }>((sql) => sql`SELECT id FROM bottle_images WHERE bottle_id = ${id} ORDER BY id`);
  expect(own).toHaveLength(2);
  const first = await query<{ bottle_image_id: number | null }>((sql) => sql`SELECT bottle_image_id FROM bottle_photo_layout WHERE bottle_id = ${id} ORDER BY position LIMIT 1`);
  expect(first[0]?.bottle_image_id).toBe(own[1]!.id);
  expect(own[0]!.id).toBe(old!.id);
});

test("+ Add a bottle of this asks first when the sheet has unsaved edits; Stay keeps them, Save and switch saves then opens Add", async ({ page }) => {
  const label = await labelWithBottles(`Add link ${stamp()}`, ["Pick A"]);
  const id = label.bottleIds[0]!;
  await page.goto(`/bottles/${id}/edit`);
  await page.getByLabel("Price", { exact: true }).fill("61");
  await page.getByRole("link", { name: "+ Add a bottle of this" }).click();
  const prompt = page.getByRole("alertdialog");
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Stay" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}/edit$`));
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue(/^61(\.00)?$/);
  await page.getByRole("link", { name: "+ Add a bottle of this" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Save and switch" }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/add\\?expression=${label.id}`), { timeout: 20_000 });
  expect(Number((await bottleRow(id)).price_paid)).toBe(61);
});

test("+ Add a bottle of this goes straight to Add when nothing is unsaved", async ({ page }) => {
  const label = await labelWithBottles(`Add link clean ${stamp()}`, ["Pick A"]);
  await page.goto(`/bottles/${label.bottleIds[0]}/edit`);
  await page.getByRole("link", { name: "+ Add a bottle of this" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/bottles/add\\?expression=${label.id}`), { timeout: 20_000 });
});

test("a new label started after choosing another label's version does not keep that version", async ({ page }) => {
  const stampName = stamp();
  const a = await labelWithBottles(`Ver carry ${stampName}`, ["Pick A"]);
  await query((sql) => sql`INSERT INTO expression_names (expression_id, name) VALUES (${a.id}, 'Carry Old Name')`);
  const brand = `Edit Ver carry ${stampName}`;
  const fresh = `Fresh Carry ${stampName}`;
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill(`Ver carry ${stampName}`);
  await page.getByRole("option", { name: new RegExp(`Ver carry ${stampName}`) }).filter({ hasNotText: "New label" }).first().click();
  await page.getByLabel("Label Version").selectOption({ label: "Carry Old Name" });
  await page.getByRole("button", { name: "Choose another" }).click();
  await search.fill(`${brand} ${fresh}`);
  await page.getByRole("option", { name: /^New label:/ }).click();
  await expect(page.getByLabel("Label Name")).toHaveValue(fresh);
  await page.getByRole("combobox", { name: "Category" }).click();
  await page.locator("[cmdk-input]").fill("Rye");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ hasText: /^Rye/ }).first().click();
  await page.getByRole("button", { name: "Save label and bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+$/, { timeout: 20_000 });
  const rows = await query<{ expression_name_id: number | null }>((sql) => sql`SELECT b.expression_name_id FROM bottles b JOIN expressions e ON e.id = b.expression_id WHERE e.name = ${fresh}`);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.expression_name_id).toBeNull();
});

async function ownImage(bottleId: number, tint: number): Promise<number> {
  const file = `e2e-own-${stamp()}-${tint}.jpg`;
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: tint, g: 90, b: 160 } } }).jpeg();
  await image.clone().toFile(path.join(UPLOADS, "bottles", file));
  await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
  const [row] = await query<{ id: number }>((sql) => sql`INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary) VALUES (${bottleId}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, false) RETURNING id`);
  return row!.id;
}
const layoutOrder = (bottleId: number) =>
  query<{ bottle_image_id: number | null; label_photo_id: number | null }>((sql) => sql`SELECT bottle_image_id, label_photo_id FROM bottle_photo_layout WHERE bottle_id = ${bottleId} ORDER BY position`);

test("with a saved layout a new photo shown before the label's photos is saved there, not appended after them", async ({ page }) => {
  const label = await labelWithBottles(`Saved layout ${stamp()}`, ["Pick A"], 1);
  const id = label.bottleIds[0]!;
  const old = await ownImage(id, 40);
  await query((sql) => sql`INSERT INTO bottle_photo_layout (bottle_id, bottle_image_id, position, hidden) VALUES (${id}, ${old}, 0, false)`);
  await query((sql) => sql`INSERT INTO bottle_photo_layout (bottle_id, label_photo_id, position, hidden) VALUES (${id}, ${label.photoIds[0]!}, 1, false)`);
  await page.goto(`/bottles/${id}/edit`);
  await page.getByLabel("Photo files").setInputFiles({ name: "mid.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  const added = (await query<{ id: number }>((sql) => sql`SELECT id FROM bottle_images WHERE bottle_id = ${id} AND id <> ${old}`))[0]!.id;
  expect((await layoutOrder(id)).map((row) => row.bottle_image_id ?? `label${row.label_photo_id}`)).toEqual([old, added, `label${label.photoIds[0]}`]);
});

test("To bottle on a label photo then Set as hero photo saves the transferred photo as the bottle's first", async ({ page }) => {
  const label = await labelWithBottles(`Transfer hero ${stamp()}`, ["Pick A"], 2);
  const id = label.bottleIds[0]!;
  const old = await ownImage(id, 200);
  await page.goto(`/bottles/${id}/edit`);
  // The slot lists the bottle's own photo, then the label's two.
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To bottle" }).click();
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  await page.getByRole("button", { name: "Save label and bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  const own = await query<{ id: number }>((sql) => sql`SELECT id FROM bottle_images WHERE bottle_id = ${id} AND id <> ${old}`);
  expect(own).toHaveLength(1);
  expect((await layoutOrder(id))[0]!.bottle_image_id).toBe(own[0]!.id);
});

test("with a bottle open, a new photo sent To label and made the hero leads the bottle and leaves the label's hero alone", async ({ page }) => {
  const label = await labelWithBottles(`Label hero bottle ${stamp()}`, ["Pick A"], 1);
  const id = label.bottleIds[0]!;
  await ownImage(id, 90);
  await page.goto(`/bottles/${id}/edit`);
  await page.getByLabel("Photo files").setInputFiles({ name: "tolabel.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To label" }).click();
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  await page.getByRole("button", { name: "Save label and bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  const photos = await query<{ id: number; is_hero: boolean }>((sql) => sql`SELECT id, is_hero FROM expression_photos WHERE expression_id = ${label.id} ORDER BY id`);
  expect(photos).toHaveLength(2);
  expect(photos.find((photo) => photo.id === label.photoIds[0])!.is_hero).toBe(true);
  expect((await layoutOrder(id))[0]!.label_photo_id).toBe(photos.find((photo) => photo.id !== label.photoIds[0])!.id);
});

test("on the label page, choosing the stored hero again after a new photo keeps the stored hero", async ({ page }) => {
  const label = await labelWithBottles(`Label hero back ${stamp()}`, ["Pick A"], 1);
  await page.goto(`/expressions/${label.id}/edit`);
  await page.getByLabel("Photo files").setInputFiles({ name: "back.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  // The stored photo is second now: choose it again.
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  await page.getByRole("button", { name: /^Save label/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/expressions/${label.id}(\\?.*)?$`), { timeout: 20_000 });
  const photos = await query<{ id: number; is_hero: boolean }>((sql) => sql`SELECT id, is_hero FROM expression_photos WHERE expression_id = ${label.id} ORDER BY id`);
  expect(photos).toHaveLength(2);
  expect(photos.find((photo) => photo.is_hero)!.id).toBe(label.photoIds[0]);
});

test("a stored own photo sent To label keeps its place at the front of the bottle after Save", async ({ page }) => {
  const label = await labelWithBottles(`Own to label ${stamp()}`, ["Pick A"], 1);
  const id = label.bottleIds[0]!;
  const a = await ownImage(id, 60);
  const b = await ownImage(id, 160);
  await page.goto(`/bottles/${id}/edit`);
  await page.getByRole("img", { name: "First photo" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To label" }).click();
  await page.getByRole("button", { name: "Save label and bottle", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/bottles/${id}$`), { timeout: 20_000 });
  expect(await query((sql) => sql`SELECT 1 FROM bottle_images WHERE id = ${a}`)).toHaveLength(0);
  expect(await query((sql) => sql`SELECT 1 FROM bottle_images WHERE id = ${b}`)).toHaveLength(1);
  const order = await layoutOrder(id);
  const moved = (await query<{ id: number }>((sql) => sql`SELECT id FROM expression_photos WHERE expression_id = ${label.id} AND id <> ${label.photoIds[0]!}`))[0]!.id;
  expect(order[0]!.label_photo_id).toBe(moved);
});

test("on Add for an existing label, a new photo sent To label and made the hero leads the bottle and leaves the label's hero alone", async ({ page }) => {
  const label = await labelWithBottles(`Add label hero ${stamp()}`, ["Pick A"], 1);
  await page.goto(`/bottles/add?expression=${label.id}&look=new`);
  await page.getByLabel("Photo files").setInputFiles({ name: "addhero.png", mimeType: "image/png", buffer: png });
  await page.getByRole("img", { name: "First photo" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To label" }).click();
  await page.getByRole("img", { name: "First photo" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set as hero photo" }).click();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+$/, { timeout: 20_000 });
  const id = Number(page.url().split("/").pop());
  const photos = await query<{ id: number; is_hero: boolean }>((sql) => sql`SELECT id, is_hero FROM expression_photos WHERE expression_id = ${label.id}`);
  expect(photos).toHaveLength(2);
  expect(photos.find((photo) => photo.id === label.photoIds[0])!.is_hero).toBe(true);
  const added = photos.find((photo) => photo.id !== label.photoIds[0])!.id;
  expect((await layoutOrder(id))[0]!.label_photo_id).toBe(added);
});
