import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase, seedTournamentField } from "./support/tournament-field";

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  await seedTournamentField();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("Category can be hidden only while exactly one category is filtered", async ({ page }) => {
  await page.goto("/bulk-editor");
  const grid = page.getByRole("grid", { name: "Bulk editor" });
  await expect(grid).toBeVisible();
  const categoryHeader = grid.locator("thead tr:last-child th").filter({ hasText: /^Category$/ });
  const fields = page.getByRole("button", { name: /^Fields/ });
  const labelGroup = page.getByRole("group", { name: "Label", exact: true });
  const category = labelGroup.getByLabel("Category", { exact: true });
  const categoryFilter = page.getByRole("button", { name: "Filter by category" });

  await fields.click();
  await expect(category).toBeDisabled();
  await expect(labelGroup.getByText("Filter to one category to hide", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await categoryFilter.click();
  await page.getByRole("button", { name: "Bourbon", exact: true, pressed: false }).click();
  await page.keyboard.press("Escape");
  await fields.click();
  await expect(category).toBeEnabled();
  await category.uncheck();
  await page.keyboard.press("Escape");
  await expect(categoryHeader).toHaveCount(0);

  await categoryFilter.click();
  await page.getByRole("button", { name: "Scotch Whisky", exact: true, pressed: false }).click();
  await page.keyboard.press("Escape");
  await expect(categoryHeader).toBeVisible();
  await fields.click();
  await expect(category).toBeDisabled();
  await expect(labelGroup.getByText("Filter to one category to hide", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await categoryFilter.click();
  await page.getByRole("button", { name: "Scotch Whisky", exact: true, pressed: true }).click();
  await page.keyboard.press("Escape");
  await expect(categoryHeader).toHaveCount(0);
});


test("The fields offered follow the categories filtered, and a saved choice survives", async ({ page }) => {
  await page.goto("/bulk-editor");
  const grid = page.getByRole("grid", { name: "Bulk editor" });
  await expect(grid).toBeVisible();
  const header = (name: string) => grid.locator("thead tr:last-child th").filter({ hasText: new RegExp(`^${name}$`) });
  const fields = page.getByRole("button", { name: /^Fields/ });
  const labelGroup = page.getByRole("group", { name: "Label", exact: true });
  const categoryFilter = page.getByRole("button", { name: "Filter by category" });
  const toggle = async (name: string, pressed: boolean) => {
    await categoryFilter.click();
    await page.getByRole("button", { name, exact: true, pressed }).click();
    await page.keyboard.press("Escape");
  };

  await fields.click();
  await page.getByRole("button", { name: "Show all" }).click();
  await page.keyboard.press("Escape");
  await expect(header("Mashbill")).toBeVisible();

  // Vodka has no mashbill: the column goes, and the picker no longer offers it.
  await toggle("Vodka", false);
  await expect(header("Mashbill")).toHaveCount(0);
  await expect(header("Brand")).toBeVisible();
  await fields.click();
  await expect(labelGroup.getByLabel("Mashbill", { exact: true })).toHaveCount(0);
  await expect(labelGroup.getByLabel("Distillery", { exact: true })).toHaveCount(1);
  await page.keyboard.press("Escape");

  // A single malt has no mashbill picker on the form, whatever its field group says.
  await toggle("Vodka", true);
  await toggle("Single Malt Scotch Whisky", false);
  await expect(header("Mashbill")).toHaveCount(0);
  await toggle("Single Malt Scotch Whisky", true);
  await toggle("Vodka", false);

  // Two categories show every field either of them uses.
  await toggle("Bourbon", false);
  await expect(header("Mashbill")).toBeVisible();

  // Hide Mashbill with Bourbon filtered; it stays hidden while Vodka alone is filtered and after the filters are cleared.
  await fields.click();
  await labelGroup.getByLabel("Mashbill", { exact: true }).uncheck();
  await page.keyboard.press("Escape");
  await expect(header("Mashbill")).toHaveCount(0);
  await toggle("Bourbon", true);
  await toggle("Vodka", true);
  await expect(header("Mashbill")).toHaveCount(0);
  await fields.click();
  await expect(labelGroup.getByLabel("Mashbill", { exact: true })).not.toBeChecked();
  await page.keyboard.press("Escape");
});


const sheet = (page: Page) => page.getByRole("grid", { name: "Bulk editor" });
const cell = (page: Page, row: number, column: number) => sheet(page).locator(`td[data-r="${row}"][data-c="${column}"]`);
const lastRow = async (page: Page) => (await sheet(page).locator("tbody tr").count()) - 1;

async function col(page: Page, header: string): Promise<number> {
  const names = await sheet(page).locator("thead tr:last-child th").allTextContents();
  const index = names.findIndex((name) => name.trim() === header);
  expect(index, `no "${header}" column`).toBeGreaterThanOrEqual(0);
  return index;
}

async function filterCategories(page: Page, ...names: string[]) {
  await page.goto("/bulk-editor");
  await expect(sheet(page)).toBeVisible();
  await page.getByRole("button", { name: "Filter by category" }).click();
  for (const name of names) await page.getByRole("button", { name, exact: true, pressed: false }).click();
  await page.keyboard.press("Escape");
}

async function newLabel(page: Page, brand: string, label: string): Promise<number> {
  const row = await lastRow(page);
  await cell(page, row, await col(page, "Brand")).click();
  await page.keyboard.type(brand);
  await page.keyboard.press("Enter");
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
  return row;
}

async function savedCategory(label: string): Promise<string | undefined> {
  const db = postgres(process.env.DATABASE_URL!);
  try {
    const [category] = await db<{ name: string }[]>`
      select c.name from expressions e join categories c on c.id = e.category_id where e.name = ${label}`;
    return category?.name;
  } finally {
    await db.end();
  }
}

// Same clipboard event helper as bulk-editor.spec.ts; creation still requires Enter on Create.
const paste = (page: Page, text: string) => page.evaluate((t) => {
  const data = new DataTransfer();
  data.setData("text/plain", t);
  document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, text);

test("a new label takes Bourbon with Category hidden and saves", async ({ page }) => {
  await filterCategories(page, "Bourbon");
  await page.getByRole("button", { name: /^Fields/ }).click();
  await page.getByRole("group", { name: "Label", exact: true }).getByLabel("Category", { exact: true }).uncheck();
  await page.keyboard.press("Escape");
  await expect(sheet(page).locator("thead tr:last-child th").filter({ hasText: /^Category$/ })).toHaveCount(0);

  await newLabel(page, "Zzyzx Hidden Distilling", "Hidden Category Cask");
  await cell(page, 0, await col(page, "Brand")).click();
  await expect(page.getByText("Needs a category", { exact: true })).toHaveCount(0);
  await expect.poll(() => savedCategory("Hidden Category Cask"), { timeout: 20_000 }).toBe("Bourbon");
});

test("a shown Category defaults to Bourbon and an explicit category wins", async ({ page }) => {
  await filterCategories(page, "Bourbon");
  const row = await newLabel(page, "Zzyzx Shown Distilling", "Shown Category Cask");
  const category = await col(page, "Category");
  await expect(cell(page, row, category)).toHaveText("Bourbon");
  await cell(page, row, category).click();
  await page.keyboard.type("scotch whisky");
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Scotch Whisky");
  await page.keyboard.press("Tab");
  await expect(cell(page, row, category)).toHaveText("Scotch Whisky");
  await cell(page, 0, await col(page, "Brand")).click();
  await expect.poll(() => savedCategory("Shown Category Cask"), { timeout: 20_000 }).toBe("Scotch Whisky");
});

test("an existing label keeps its own category under a Bourbon filter", async ({ page }) => {
  const db = postgres(process.env.DATABASE_URL!);
  let labelId: number;
  try {
    const [owner] = await db`select id from users where username = 'admin'`;
    const [category] = await db`select id from categories where name = 'Scotch Whisky'`;
    const [brand] = await db`
      insert into brands (name, slug, owner_id)
      values ('Zzyzx Existing Distilling', 'zzyzx-category-existing', ${owner!.id}) returning id`;
    const [label] = await db<{ id: number }[]>`
      insert into expressions (brand_id, category_id, name, slug, owner_id)
      values (${brand!.id}, ${category!.id}, 'Existing Scotch Cask', 'existing-scotch-cask', ${owner!.id}) returning id`;
    labelId = label!.id;
  } finally {
    await db.end();
  }

  await filterCategories(page, "Bourbon");
  const row = await newLabel(page, "Zzyzx Existing Distilling", "Existing Scotch Cask");
  await expect(cell(page, row, await col(page, "Category"))).toHaveText("Scotch Whisky");
  await cell(page, 0, await col(page, "Brand")).click();
  const check = postgres(process.env.DATABASE_URL!);
  try {
    await expect.poll(async () => {
      const [count] = await check`select count(*)::int as n from bottles where expression_id = ${labelId}`;
      return count!.n;
    }, { timeout: 20_000 }).toBe(1);
    expect(await savedCategory("Existing Scotch Cask")).toBe("Scotch Whisky");
  } finally {
    await check.end();
  }
});

test("a new label still needs a category with two categories filtered", async ({ page }) => {
  await filterCategories(page, "Bourbon", "Scotch Whisky");
  const row = await newLabel(page, "Zzyzx Multiple Distilling", "Multiple Category Cask");
  await cell(page, 0, await col(page, "Brand")).click();
  await expect(cell(page, row, await col(page, "Category"))).toContainText("Needs a category");
  expect(await savedCategory("Multiple Category Cask")).toBeUndefined();
});

test("a pasted new label takes Bourbon without waiting for a category", async ({ page }) => {
  await filterCategories(page, "Bourbon");
  const row = await lastRow(page);
  const [brand, label, category] = [await col(page, "Brand"), await col(page, "Label"), await col(page, "Category")];
  await cell(page, row, brand).click();
  await paste(page, "Tz\tPasted Category Cask");
  const notice = page.locator("[aria-live=polite]").filter({ hasText: /Pasted/ });
  await expect(notice).toContainText("Added 1 new row");
  // Only the new label needs deliberate creation; no category text was pasted or left waiting.
  await expect(notice).toContainText("1 to choose");
  await expect(notice).not.toContainText(/waiting|Needs a category/);
  await cell(page, row, label).click();
  await page.keyboard.press("Enter");
  await expect(sheet(page).locator("input:not([type=checkbox])")).toHaveValue("Pasted Category Cask");
  await expect(page.getByRole("option", { name: /Create .Pasted Category Cask./ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(cell(page, row, category)).toHaveText("Bourbon");
  await expect(cell(page, row, category)).not.toContainText("Choose");
  await cell(page, 0, brand).click();
  await expect(page.getByText("Needs a category", { exact: true })).toHaveCount(0);
  await expect.poll(() => savedCategory("Pasted Category Cask"), { timeout: 20_000 }).toBe("Bourbon");
});
