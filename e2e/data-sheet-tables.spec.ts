import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** The data-sheet look (phase 4C): distilleries, mashbills and finishes are tables with dashed add bars, and each distillery row carries a share and a Stated / Inferred source. */

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

async function pick(page: Page, comboboxLabel: string, search: string, optionLabel?: string) {
  const target = optionLabel ?? search;
  await page.getByRole("combobox", { name: comboboxLabel }).click();
  await page.locator("[cmdk-input]").fill(search);
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ has: page.getByText(target, { exact: true }) }).first().click();
}

async function openNewForm(page: Page) {
  await page.goto("/expressions/new?look=new");
  await page.getByRole("option", { name: "New label", exact: true }).click();
  await expect(page.getByLabel("Label Name")).toBeVisible();
}

test("Distilled by is a table with shares, a total and a Stated / Inferred source", async ({ page }) => {
  await openNewForm(page);
  await pick(page, "Category", "Bourbon");
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await pick(page, "Add distilleries", "Tennessee", "Tennessee Distilling Ltd.");

  await expect(page.getByRole("columnheader", { name: /^distillery$/i })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /^share$/i })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /^source$/i })).toBeVisible();

  await page.getByLabel("Share of Bardstown Bourbon Company", { exact: true }).fill("60");
  await page.getByLabel("Share of Tennessee Distilling Ltd.", { exact: true }).fill("40");
  await expect(page.getByText("100% ✓", { exact: true })).toBeVisible();

  await page.getByLabel("Share of Tennessee Distilling Ltd.", { exact: true }).fill("30");
  await expect(page.getByText("90%", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("100% ✓", { exact: true })).toHaveCount(0);

  const source = page.getByRole("radiogroup", { name: "Source of Tennessee Distilling Ltd." });
  await source.getByRole("radio", { name: "Inferred", exact: true }).click();
  await expect(source.getByRole("radio", { name: "Inferred", exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(source.getByRole("radio", { name: "Stated", exact: true })).toHaveAttribute("aria-checked", "false");
});

test("or not disclosed opens the place form and closing it clears it", async ({ page }) => {
  await openNewForm(page);
  await pick(page, "Category", "Bourbon");

  const toggle = page.getByRole("button", { name: "or not disclosed (pick the place)", exact: true });
  await toggle.click();
  await expect(page.getByText("Country", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "or not disclosed (pick the place)", exact: true }).click();
  await expect(page.getByText("Country", { exact: true })).toHaveCount(0);
});

test("a label's distilleries and shares survive a save and open the same in both looks", async ({ page }) => {
  const name = `Sheet Tables ${Date.now()}`;
  await openNewForm(page);
  await pick(page, "Category", "Bourbon");
  await pick(page, "Brand", "Pursuit Spirits");
  await page.getByLabel("Label Name").fill(name);
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await pick(page, "Add distilleries", "Tennessee", "Tennessee Distilling Ltd.");
  await page.getByLabel("Share of Bardstown Bourbon Company", { exact: true }).fill("60");
  await page.getByLabel("Share of Tennessee Distilling Ltd.", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();

  for (const look of ["new", "old"] as const) {
    await page.goto(`${url}/edit?look=${look}`);
    const inputs = page.locator('input[id^="distilleryLinks-amount-"]');
    await expect(inputs.nth(0)).toHaveValue("60");
    await expect(inputs.nth(1)).toHaveValue("40");
  }
});

test("Mashbill is a table with a Made by column", async ({ page }) => {
  await openNewForm(page);
  await pick(page, "Category", "Bourbon");

  await page.getByRole("combobox", { name: "Add mashbills" }).click();
  await page.locator('[cmdk-item]:not([data-value="__create__"])').first().click();

  await expect(page.getByRole("columnheader", { name: /^recipe$/i })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /^made by$/i })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /^source$/i })).toBeVisible();
});

const RECIPE = "78% Corn · 10% Rye · 12% Malted Barley";
const mashbillSource = (page: Page) => page.getByRole("radiogroup", { name: `Source of ${RECIPE}` });
const checked = (page: Page, text: "Stated" | "Inferred") => mashbillSource(page).getByRole("radio", { name: text, exact: true });

async function addMashbill(page: Page) {
  await page.getByRole("combobox", { name: "Add mashbills" }).click();
  await page.locator("[cmdk-input]").fill("78% Corn");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ hasText: "78% Corn" }).first().click();
  await expect(mashbillSource(page)).toBeVisible();
}

async function newBourbon(page: Page, name: string) {
  await openNewForm(page);
  await pick(page, "Category", "Bourbon");
  await pick(page, "Brand", "Pursuit Spirits");
  await page.getByLabel("Label Name").fill(name);
}

test("a mashbill says Stated or Inferred, and the choice survives a save", async ({ page }) => {
  await newBourbon(page, `Mash Source ${Date.now()}`);
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await addMashbill(page);
  await expect(page.getByRole("columnheader", { name: /^source$/i })).toHaveCount(2);
  await expect(checked(page, "Stated")).toHaveAttribute("aria-checked", "true");

  await checked(page, "Inferred").click();
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();

  await page.goto(`${url}/edit?look=new`);
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "true");
  await expect(checked(page, "Stated")).toHaveAttribute("aria-checked", "false");
  // The distillery's own source is its own: this one stayed Stated.
  await expect(page.getByRole("radiogroup", { name: "Source of Bardstown Bourbon Company" }).getByRole("radio", { name: "Stated", exact: true })).toHaveAttribute("aria-checked", "true");
});

test("the older look ticks Inferred beside Made by, and the sheet opens it the same", async ({ page }) => {
  await page.goto("/expressions/new?look=old");
  await page.getByRole("option", { name: "New label", exact: true }).click();
  await page.getByLabel("Label Name").fill(`Mash Old ${Date.now()}`);
  await pick(page, "Category", "Bourbon");
  await pick(page, "Brand", "Pursuit Spirits");
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await pick(page, "Add distilleries", "Tennessee", "Tennessee Distilling Ltd.");
  await page.getByRole("combobox", { name: "Add mashbills" }).click();
  await page.locator("[cmdk-input]").fill("78% Corn");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ hasText: "78% Corn" }).first().click();
  const tick = page.getByRole("group", { name: "Mashbills", exact: true }).getByRole("checkbox", { name: "Inferred", exact: true });
  await expect(page.locator('select[id^="mashbillLinks-distillery-"]')).toBeVisible();
  await expect(tick).not.toBeChecked();
  await page.locator('select[id^="mashbillLinks-distillery-"]').selectOption({ label: "Tennessee Distilling Ltd." });
  await tick.check();
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);

  await page.goto(`${page.url()}/edit?look=new`);
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel(`Distillery of ${RECIPE}`).locator("option:checked")).toHaveText("Tennessee Distilling Ltd.");
});

test("with two distilleries a mashbill has both the Made by choice and the source, and both save", async ({ page }) => {
  await newBourbon(page, `Mash Two ${Date.now()}`);
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await pick(page, "Add distilleries", "Tennessee", "Tennessee Distilling Ltd.");
  await addMashbill(page);
  const madeBy = page.getByLabel(`Distillery of ${RECIPE}`);
  await expect(madeBy).toBeVisible();
  await expect(mashbillSource(page)).toBeVisible();

  await madeBy.selectOption({ label: "Tennessee Distilling Ltd." });
  await checked(page, "Inferred").click();
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();

  await page.goto(`${url}/edit?look=new`);
  await expect(page.getByLabel(`Distillery of ${RECIPE}`).locator("option:checked")).toHaveText("Tennessee Distilling Ltd.");
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "true");
});

test("Stated can be chosen again on a saved label, and it saves", async ({ page }) => {
  await newBourbon(page, `Mash Back ${Date.now()}`);
  await addMashbill(page);
  await checked(page, "Inferred").click();
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();

  await page.goto(`${url}/edit?look=new`);
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "true");
  await checked(page, "Stated").click();
  await expect(checked(page, "Stated")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);

  await page.goto(`${url}/edit?look=new`);
  await expect(checked(page, "Stated")).toHaveAttribute("aria-checked", "true");
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "false");
});

test("on a phone the mashbill table keeps its table roles", async ({ page }) => {
  await newBourbon(page, `Mash Roles ${Date.now()}`);
  await pick(page, "Add distilleries", "Bardstown", "Bardstown Bourbon Company");
  await addMashbill(page);
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`${url}/edit?look=new`);
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Recipe", exact: true }) });
  await expect(table).toBeVisible();
  for (const heading of ["Recipe", "Share", "Made by", "Source"]) await expect(table.getByRole("columnheader", { name: heading, exact: true })).toHaveCount(1);
  await expect(table.getByRole("row", { name: /78% Corn/ })).toHaveCount(1);
  await expect(table.getByRole("cell").first()).toBeVisible();
  // The roles are written out, whatever the browser does with a changed display.
  await expect(table.locator('xpath=self::table[@role="table"]')).toHaveCount(1);
  await expect(table.locator('thead[role="rowgroup"], tbody[role="rowgroup"]')).toHaveCount(2);
  await expect(table.locator('tr[role="row"]')).not.toHaveCount(0);
  await expect(table.locator("td:not([role=cell]), th:not([role=columnheader]), tr:not([role=row])")).toHaveCount(0);
});

test("removing an inferred mashbill and adding it back starts it as Stated and saves it as Stated", async ({ page }) => {
  await newBourbon(page, `Mash Readd ${Date.now()}`);
  await addMashbill(page);
  await checked(page, "Inferred").click();
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();

  await page.goto(`${url}/edit?look=new`);
  await expect(checked(page, "Inferred")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: `Remove ${RECIPE}`, exact: true }).click();
  await addMashbill(page);
  await expect(checked(page, "Stated")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);

  await page.goto(`${url}/edit?look=new`);
  await expect(checked(page, "Stated")).toHaveAttribute("aria-checked", "true");
});

test("a single malt's inferred mashbill keeps its mark when something else on the label is saved", async ({ page }) => {
  const name = `Malt Mark ${Date.now()}`;
  await openNewForm(page);
  await pick(page, "Category", "Single Malt Scotch Whisky");
  await pick(page, "Brand", "Pursuit Spirits");
  await page.getByLabel("Label Name").fill(name);
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);
  const url = page.url();
  const id = Number(url.split("/").pop());

  assertThrowawayDatabase();
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1, onnotice: () => {} });
  const marked = async () => (await db<{ is_inferred: boolean }[]>`SELECT is_inferred FROM expression_mashbills WHERE expression_id = ${id}`).map((row) => row.is_inferred);
  try {
    // Creating a single malt linked its fixed recipe; mark that link.
    await db`UPDATE expression_mashbills SET is_inferred = true WHERE expression_id = ${id}`;
    expect(await marked()).toEqual([true]);

    await page.goto(`${url}/edit?look=new`);
    await page.getByLabel("Label Name").fill(`${name} edited`);
    await page.getByRole("button", { name: "Save label", exact: true }).click();
    await expect(page).toHaveURL(/\/expressions\/\d+$/);
    // The save happened (it renamed the label), and the mark is still there.
    expect((await db<{ name: string }[]>`SELECT name FROM expressions WHERE id = ${id}`)[0]?.name).toBe(`${name} edited`);
    expect(await marked()).toEqual([true]);
  } finally {
    await db.end();
  }
});

test("Finish shows None until one is added", async ({ page }) => {
  await openNewForm(page);
  await pick(page, "Category", "Bourbon");
  await expect(page.getByText("None ✓", { exact: true })).toBeVisible();

  await pick(page, "Add finishes", "French Oak");
  await expect(page.getByText("None ✓", { exact: true })).toHaveCount(0);
});
