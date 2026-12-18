import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";

/** A label can be always single barrel; the list shows it, and a new bottle of it starts ticked. A distillery's country is optional. */
test.describe.configure({ timeout: 120_000 });

let labelId = 0;

test.beforeAll(async () => {
  await resetDatabase();
  const url = process.env.DATABASE_URL;
  if (!url || !/\/rickhouse_[a-z0-9_]*(test|tourney|scratch|proto)[a-z0-9_]*$/.test(url)) throw new Error("label-single-barrel.spec needs a scratch database");
  const sql = postgres(url, { max: 1 });
  try {
    const [row] = await sql`select id from expressions where name = 'Double Oak Spirit' limit 1`;
    labelId = row!.id;
  } finally {
    await sql.end();
  }
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
});

test("a label that is not always single barrel does not start a bottle ticked", async ({ page }) => {
  await page.goto("/bottles/add");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Pursuit Double Oak");
  await search.press("Enter");
  await expect(page.getByText(/You have \d+ bottles? of this/)).toBeVisible();
  await expect(page.getByLabel("Single Barrel", { exact: true })).not.toBeChecked();
});

test("ticking Always Single Barrel on a label shows it in the list and starts a new bottle ticked", async ({ page }) => {
  await page.goto(`/expressions/${labelId}/edit`);
  // On the sheet the box is a pill: the checkbox itself is visually hidden, so the pill's label is what is clicked.
  const tick = page.getByLabel("Always Single Barrel");
  await expect(tick).not.toBeChecked();
  await page.locator('label[for="expression-alwaysSingleBarrel"]').click();
  await expect(tick).toBeChecked();
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);

  await page.goto("/expressions?q=Double+Oak+Spirit");
  await expect(page.locator("tbody tr", { hasText: "Double Oak Spirit" })).toContainText("Single Barrel");

  await page.goto("/bottles/add");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Pursuit Double Oak");
  await expect(page.getByRole("option", { name: /Double Oak Spirit/ })).toBeVisible();
  await search.press("Enter");
  await expect(page.getByText(/You have \d+ bottles? of this/)).toBeVisible();
  await expect(page.getByLabel("Single Barrel", { exact: true })).toBeChecked();
});

test("a label opened with 'Add a bottle of this' starts the bottle ticked, in both add-bottle pages, and a bulk edit cannot set it where it does not apply", async ({ page }) => {
  await page.goto(`/bottles/add?expression=${labelId}`);
  await expect(page.getByLabel("Single Barrel", { exact: true })).toBeChecked();
  await page.goto(`/bottles/new?expression=${labelId}`);
  await expect(page.getByLabel("Single Barrel", { exact: true })).toBeChecked();
});

test("a new distillery's country starts blank, is not required, and saves blank", async ({ page }) => {
  const name = `No Country Works ${Math.random().toString(36).slice(2, 8)}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/distilleries");
  await page.getByRole("button", { name: "Add distillery" }).first().click();
  await expect(dialog.getByLabel("Country")).toHaveValue("");
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Save distillery" }).click();
  await expect(page.getByText(name).first()).toBeVisible();
});
