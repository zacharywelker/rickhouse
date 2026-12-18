import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openNewLabelForm } from "./support/new-label";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { logTasting } from "./support/log-tasting";

const stamp = () => Math.random().toString(36).slice(2, 8);

// Specs create real rows; start each file from the seeded baseline.
test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

/** Rows in an open picker, never the "Create …" row. */
const EXISTING_OPTION = '[cmdk-item]:not([data-value="__create__"])';

/**
 * Selects an existing option in one of the combobox pickers.
 *
 * Matched on the option's own label element rather than its accessible name,
 * because the name also picks up the hint ("in American Whiskey", or the
 * company behind a brand). The create row is excluded by selector: matching it
 * by accident silently creates a duplicate record instead of failing.
 */
async function pick(page: Page, comboboxLabel: string, search: string, optionLabel?: string) {
  const target = optionLabel ?? search;
  await page.getByRole("combobox", { name: comboboxLabel }).click();
  await page.locator("[cmdk-input]").fill(search);
  await page
    .locator(EXISTING_OPTION)
    .filter({ has: page.getByText(target, { exact: true }) })
    .first()
    .click();
}

/** Uses the inline "create new" row rather than selecting something existing. */
async function pickCreate(page: Page, comboboxLabel: string, name: string) {
  await page.getByRole("combobox", { name: comboboxLabel }).click();
  await page.locator("[cmdk-input]").fill(name);
  await page.locator('[cmdk-item][data-value="__create__"]').click();
}

test("the expression form reveals sections for the chosen category", async ({ page }) => {
  await openNewLabelForm(page);

  // Bourbon is a whiskey category: process fields, no rum fields.
  await pick(page, "Category", "Bourbon");
  await expect(page.getByRole("heading", { name: "Process" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rum detail" })).toBeHidden();
  await expect(page.getByLabel("Bottled in bond")).toBeVisible();

  // Switching to Rum swaps the section.
  await pick(page, "Category", "Rum");
  await expect(page.getByRole("heading", { name: "Rum detail" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Process" })).toBeHidden();
  await expect(page.getByLabel("Marque")).toBeVisible();
});

// The pick block lives on the bottle since M7 — a label does not know whether
// any given bottle of it was a store pick.
test("single barrel reveals the pick detail on the bottle, not the label", async ({ page }) => {
  await openNewLabelForm(page);
  await expect(page.getByLabel("Single Barrel", { exact: true })).toBeHidden();

  await page.goto("/bottles/new");
  // A label first: Warehouse is hidden for spirits that have none, and the form does not know the spirit until one is chosen.
  await pick(page, "Label", "Double Oak Spirit", "Pursuit Spirits Double Oak Spirit");
  await expect(page.getByRole("heading", { name: /Single.barrel detail/ })).toBeHidden();

  await page.getByLabel("Single Barrel", { exact: true }).check();
  await expect(page.getByRole("heading", { name: /Single.barrel detail/ })).toBeVisible();
  await expect(page.getByLabel("Warehouse")).toBeVisible();
  // A plain single barrel has no pick behind it; only a private selection does.
  await expect(page.getByLabel("Picked By")).toBeHidden();

  await page.getByLabel("Private Selection", { exact: true }).check();
  await expect(page.getByLabel("Picked By")).toBeVisible();
});

test("rejects a bottling date before the fill date", async ({ page }) => {
  await page.goto("/bottles/new");
  await pick(page, "Label", "Double Oak Spirit", "Pursuit Spirits Double Oak Spirit");
  await page.getByLabel("Barrel Filled").fill("2020-06-01");
  await page.getByLabel("Bottled", { exact: true }).fill("2019-06-01");
  await page.getByRole("button", { name: "Add bottle" }).click();

  await expect(page.getByRole("alert").filter({ hasText: /Bottled before it was filled/ }).first()).toBeVisible();
});

test("creates a blended expression with ordered distilleries, then a bottle, then its page", async ({ page }) => {
  const suffix = stamp();
  const name = `Double Oak ${suffix}`;
  const newDistillery = `Inline Cooperage ${suffix}`;

  // --- the expression ---
  await openNewLabelForm(page);
  await pick(page, "Brand", "Pursuit Spirits");
  await pick(page, "Category", "Bourbon");
  await page.getByLabel("Label Name").fill(name);
  await page.getByLabel("Proof", { exact: true }).fill("108");
  await page.getByLabel("Age Statement", { exact: true }).fill("NAS (labeled Straight, so at least 2 years)");
  await page.getByLabel("MSRP").fill("69.99");
  await page.getByLabel("UPC / barcode").fill("081234567890");

  // Three distilleries, one of them created without leaving the form.
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await pick(page, "Add distilleries", "Tennessee", "Tennessee Distilling Ltd.");
  await pickCreate(page, "Add distilleries", newDistillery);

  const distilleryList = page.getByRole("group", { name: "Distilleries" });
  await expect(distilleryList.getByRole("listitem")).toHaveCount(3);

  // Order is meaningful, so check it can be changed.
  await distilleryList.getByRole("button", { name: `Move ${newDistillery} up` }).click();
  await expect(distilleryList.getByRole("listitem").nth(1)).toContainText(newDistillery);

  await pick(page, "Add finishes", "French Oak");
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  // A saved label opens its own page.
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await page.goto("/expressions");
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  // --- the bottle ---
  await page.goto("/bottles/new");
  await pick(page, "Label", name, `Pursuit Spirits ${name}`);
  await page.getByLabel("Price paid").fill("69.99");
  await pick(page, "Store", "P.Club", "P.Club by Pursuit Spirits");
  await page.getByLabel("Date acquired").fill("2025-03-27");
  await page.getByRole("button", { name: "Add bottle" }).click();

  // --- its own page ---
  await expect(page).toHaveURL(/\/bottles\/\d+$/);
  await expect(page.getByRole("heading", { name: `Pursuit Spirits ${name}` })).toBeVisible();
  await expect(page.getByText("108", { exact: true })).toBeVisible();
  await expect(page.getByText("54%", { exact: true })).toBeVisible(); // ABV, generated from proof
  await expect(page.getByText("$69.99").first()).toBeVisible();
  await expect(page.getByText("081234567890")).toBeVisible();

  // The blend shows every contributor, in the order chosen.
  const chips = page.getByRole("listitem");
  await expect(chips.filter({ hasText: "Bardstown Bourbon Company" })).toBeVisible();
  await expect(chips.filter({ hasText: newDistillery })).toBeVisible();
  await expect(chips.filter({ hasText: "French Oak" })).toBeVisible();
});

/**
 * Opens the seeded bottle without hardcoding an id. Since M4 the grid links on
 * the expression name, with the brand in its own column.
 */
async function openFirstBottle(page: Page) {
  await page.goto("/bottles");
  await page.getByRole("link", { name: /Double Oak Spirit/ }).first().click();
  await expect(page).toHaveURL(/\/bottles\/\d+$/);
}

test("uploads a photo and makes it the main photo", async ({ page }) => {
  await openFirstBottle(page);
  // The Add photo dialog takes the file, then asks where it belongs; Bottle keeps it on this bottle.
  await page.locator(".fg-gallery").getByRole("button", { name: "Add photo", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /Add Photo/ });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Choose photos").setInputFiles(path.join(process.cwd(), "e2e/fixtures/bottle.jpg"));
  await dialog.getByRole("button", { name: "Bottle", exact: true }).click();
  await expect(dialog.getByText("1 photo added to the bottle.")).toBeVisible({ timeout: 15000 });
  await page.keyboard.press("Escape");

  // A bottle with no photo of its own shows the new one as its main photo, and Manage photos says so.
  await page.reload();
  await page.getByRole("button", { name: "Manage photos", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Manage photos" }).getByText("Main", { exact: true }).first()).toBeVisible({ timeout: 15000 });
  await page.keyboard.press("Escape");

  // The stored image is served back through the authenticated route.
  const img = page.locator('.fg-gallery img[src^="/api/images/"]').first();
  await expect(img).toBeVisible();
  const src = await img.getAttribute("src");
  const response = await page.request.get(src!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/webp");
});

test("records a tasting note against the bottle", async ({ page }) => {
  const nose = `Brown sugar and toasted oak ${stamp()}`;
  await openFirstBottle(page);
  const bottleId = page.url().match(/\/bottles\/(\d+)$/)![1];
  await logTasting(page, { nose, rating: "8.5" });
  // The Journal was opened for this bottle, and the note shows on this bottle's own page (its Journal pane lists the bottle's tastings).
  expect(page.url()).toMatch(new RegExp(`pour=${bottleId}(&|$)`));
  await expect(page.getByTestId("pane-selected")).toContainText(nose);
  await page.goto(`/bottles/${bottleId}`);
  const tasting = page.getByTestId("journal-pane").getByTestId("journal-tasting").filter({ hasText: nose });
  await expect(tasting).toHaveCount(1);
  await expect(tasting.getByTestId("rating-bar")).toContainText("8.5");

});

test("refuses to serve a path outside the uploads directory", async ({ page }) => {
  const response = await page.request.get("/api/images/..%2F..%2F..%2Fetc%2Fpasswd");
  expect(response.status()).toBe(404);
});

test("recategorising does not silently wipe the hidden fields", async ({ page }) => {
  const name = `Ester Keeper ${stamp()}`;

  // A rum, with a value that only the rum section can write.
  await openNewLabelForm(page);
  await pick(page, "Brand", "Pursuit Spirits");
  await pick(page, "Category", "Rum");
  await page.getByLabel("Label Name").fill(name);
  await page.getByLabel("Marque").fill("DOK");
  await page.getByLabel("Esters (g/hLAA)").fill("1500");
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  await page.goto("/expressions");

  // Recategorise it as a Bourbon, which hides the rum section entirely.
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("link", { name: "Edit label" }).click();
  await expect(page.getByLabel("Esters (g/hLAA)")).toHaveValue("1500");
  await pick(page, "Category", "Bourbon");
  await expect(page.getByRole("heading", { name: "Rum detail" })).toBeHidden();
  await page.getByRole("button", { name: "Save Label" }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  await page.goto("/expressions");

  // Switching back must find the esters still there.
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("link", { name: "Edit label" }).click();
  await pick(page, "Category", "Rum");
  await expect(page.getByLabel("Esters (g/hLAA)")).toHaveValue("1500");
  await expect(page.getByLabel("Marque")).toHaveValue("DOK");
});

test("New Label searches first: a match opens its edit page", async ({ page }) => {
  await page.goto("/expressions/new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Pursuit Double Oak");
  await page.getByRole("option", { name: /Double Oak Spirit/ }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+\/edit$/);
});

test("New Label carries the typed name into the form", async ({ page }) => {
  const name = `Typed Through ${stamp()}`;
  await page.goto("/expressions/new");
  await page.getByRole("combobox", { name: "Find the label" }).fill(`Pursuit ${name}`);
  await page.getByRole("option", { name: `New label: Pursuit Spirits · ${name}` }).click();
  await expect(page.getByLabel("Label Name")).toHaveValue(name);
  await page.getByRole("button", { name: "Back to the search" }).click();
  await expect(page.getByRole("combobox", { name: "Find the label" })).toBeVisible();
});

test("a new label's photo goes up after it saves, and a failure is said on its page", async ({ page }) => {
  await openNewLabelForm(page);
  await pick(page, "Brand", "Pursuit Spirits");
  await pick(page, "Category", "Bourbon");
  await page.getByLabel("Label Name").fill(`Photo Later ${stamp()}`);
  // A private address is refused by the server, so the label saves without it.
  await page.getByRole("button", { name: "From a link" }).click();
  await page.getByLabel("Or a link").fill("http://127.0.0.1/label.jpg");
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+\?photo=failed$/);
  await expect(page.getByText("The label saved, but its photo didn't upload.", { exact: false })).toBeVisible();
});

test("a new label can be created with an uploaded photo", async ({ page }) => {
  await openNewLabelForm(page);
  await pick(page, "Brand", "Pursuit Spirits");
  await pick(page, "Category", "Bourbon");
  await page.getByLabel("Label Name").fill(`Photo Now ${stamp()}`);
  await page.getByLabel("Upload").setInputFiles(path.join(__dirname, "fixtures", "bottle.jpg"));
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  await expect(page.getByRole("button", { name: "Remove" })).toBeVisible();
});
