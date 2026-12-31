import { expect, test, type Locator } from "@playwright/test";
import { MEMBER, signIn, signOut } from "./support/auth";
import { resetDatabase } from "./support/db";

/** Unique per run, so repeated runs against the same database do not collide. */
const stamp = () => Math.random().toString(36).slice(2, 8);

// Specs create real rows; start each file from the seeded baseline.
test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("every configuration section is reachable and lists its rows", async ({ page }) => {
  // Configuration lives in the Library section of the account menu.
  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("navigation", { name: "Library" }).getByRole("link", { name: "Configuration" }).click();
  await expect(page).toHaveURL("/admin");

  for (const name of ["Categories", "Companies", "Brands", "Distilleries", "Mashbills", "Finishes", "Stores", "Tags"]) {
    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  }

  await page.goto("/admin/distilleries");
  await expect(page.getByRole("cell", { name: "Bardstown Bourbon Company", exact: true })).toBeVisible();
});

test("creates a distillery and generates its slug", async ({ page }) => {
  const name = `Willett Distillery ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/distilleries");
  await page.getByRole("button", { name: "Add distillery" }).first().click();

  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByLabel("State").fill("KY");
  await dialog.getByRole("button", { name: "Founded or defunct" }).click();
  await dialog.getByLabel("Founded").fill("1936");
  await dialog.getByRole("button", { name: "Save distillery" }).click();

  await expect(page.getByRole("cell", { name: new RegExp(`^${name}$`, "i") })).toBeVisible();

  // Reopening shows the slug that was generated from the name, in the full form.
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("URL slug")).toHaveValue(/^willett-distillery-/);
});

/** Fills the popup's ingredient rows (the first row is there already; each further row is added). */
async function fillRows(dialog: Locator, rows: Array<[string, string]>) {
  for (const [index, [grain, percent]] of rows.entries()) {
    if (index > 0) await dialog.getByRole("button", { name: "Add an ingredient" }).click();
    await dialog.locator('input[id$="-grain"]').nth(index).fill(grain);
    await dialog.locator('input[type="number"]').nth(index).fill(percent);
  }
}

const saveMashbill = (dialog: Locator) => dialog.getByRole("button", { name: "Save mashbill" });

test("the mashbill editor totals the grains live and blocks a bad sum", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/mashbills");
  await page.getByRole("button", { name: "Add mashbill" }).first().click();

  await fillRows(dialog, [["Corn", "70"]]);
  await expect(dialog).toContainText("30 short");
  await expect(saveMashbill(dialog)).toBeDisabled();

  await fillRows(dialog, [["Corn", "70"], ["Rye", "20"]]);
  await expect(dialog).toContainText("10 short");
  await expect(saveMashbill(dialog)).toBeDisabled();

  await fillRows(dialog, [["Corn", "70"], ["Rye", "20"], ["Malted Barley", "10"]]);
  await expect(saveMashbill(dialog)).toBeEnabled();
  await saveMashbill(dialog).click();
  // A mashbill is presented as its recipe, not a name.
  await expect(
    page.getByRole("cell", { name: "70% Corn · 20% Rye · 10% Malted Barley", exact: true }).first(),
  ).toBeVisible();
});

test("a secret mashbill shows its reference name instead of the estimated recipe", async ({ page }) => {
  const name = `Wheated ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/mashbills");
  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  // The reference name only appears once the mashbill is marked secret.
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Secret", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await fillRows(dialog, [["Corn", "70"], ["Wheat", "20"], ["Malted Barley", "10"]]);

  await saveMashbill(dialog).click();
  await expect(page.getByRole("cell", { name: new RegExp(`^${name}$`, "i") })).toBeVisible();
});

test("every account starts with generic styles, and can add its own with no recipe", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/mashbills");
  for (const style of ["High Rye", "Low Rye", "Wheated"]) {
    await expect(page.getByRole("cell", { name: style, exact: true })).toBeVisible();
  }

  const name = `Bottled Oddity ${stamp()}`;
  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  // A style has no recipe, so there are no grains to enter.
  await expect(dialog.getByRole("button", { name: "Add an ingredient" })).toHaveCount(0);
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await saveMashbill(dialog).click();
  await expect(page.getByRole("cell", { name: new RegExp(`^${name}$`, "i") })).toBeVisible();
});

test("grains typed in lowercase are saved title-cased", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/mashbills");
  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  await fillRows(dialog, [["corn", "61"], ["rye", "27"], ["malted barley", "12"]]);
  await saveMashbill(dialog).click();
  await expect(page.getByRole("cell", { name: "61% Corn · 27% Rye · 12% Malted Barley", exact: true })).toBeVisible();
});

test("the same mashbill cannot be added twice", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/mashbills");

  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  await fillRows(dialog, [["Corn", "62"], ["Rye", "26"], ["Malted Barley", "12"]]);
  await saveMashbill(dialog).click();
  await expect(page.getByRole("cell", { name: "62% Corn · 26% Rye · 12% Malted Barley", exact: true })).toBeVisible();

  // The same recipe again, typed in another order and case.
  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  await fillRows(dialog, [["malted barley", "12"], ["Rye", "26"], ["CORN", "62"]]);
  await saveMashbill(dialog).click();
  await expect(dialog.getByText("That recipe is already a mashbill").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // A generic style that is already there, in another case.
  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("high rye");
  await saveMashbill(dialog).click();
  await expect(dialog.getByText("There is already a mashbill called high rye").first()).toBeVisible();
});

test("the mashbill table sorts by any column, and the sort stays in the URL", async ({ page }) => {
  await page.goto("/admin/mashbills");
  const firstRecipe = () => page.locator("tbody tr").first().locator("td").first();

  await page.getByRole("link", { name: "Sort by Recipe" }).click();
  await expect(page).toHaveURL(/\?sort=name$/);
  await expect(page.getByRole("columnheader", { name: "Sort by Recipe" })).toHaveAttribute("aria-sort", "ascending");
  const ascending = await firstRecipe().innerText();

  await page.getByRole("link", { name: "Sort by Recipe" }).click();
  await expect(page).toHaveURL(/\?sort=name&dir=desc$/);
  await expect(firstRecipe()).not.toHaveText(ascending);

  // Generic styles first when sorting by that column, and still after a reload.
  await page.getByRole("link", { name: "Sort by Generic" }).click();
  await expect(page).toHaveURL(/\?sort=generic$/);
  await page.reload();
  // Columns: Recipe, Style, Secret, Generic, so Generic is the fourth cell.
  await expect(page.locator("tbody tr").first().locator("td").nth(3)).toHaveText("Yes");
});

// The whole point of the child table: the old fixed columns could hold exactly
// one unusual grain, and lost the second one's name.
test("a recipe can carry two grains the old fixed columns had no room for", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/mashbills");
  await page.getByRole("button", { name: "Add mashbill" }).first().click();

  await fillRows(dialog, [["Corn", "60"], ["Oats", "20"], ["Triticale", "10"], ["Malted Barley", "10"]]);
  await expect(saveMashbill(dialog)).toBeEnabled();

  await saveMashbill(dialog).click();
  // Convention first, then the unusual grains, biggest first.
  await expect(
    page.getByRole("cell", { name: "60% Corn · 10% Malted Barley · 20% Oats · 10% Triticale", exact: true }).first(),
  ).toBeVisible();
});

// Mashbills lost their distillery field in 1daaf55 (the link is per label
// now), so the inline-create path is exercised from the distillery form's
// company picker instead.
test("creates a company inline from the distillery picker", async ({ page }) => {
  const company = `Inline Company ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/distilleries");
  await page.getByRole("button", { name: "Add distillery" }).first().click();

  // The point of this: the company does not exist, and we never leave.
  await dialog.getByRole("combobox", { name: "Company" }).click();
  await page.locator("[cmdk-input]").fill(company);
  await page.locator('[cmdk-item][data-value="__create__"]').click();

  await expect(dialog.getByRole("combobox", { name: "Company" })).toContainText(company);

  const name = `Inline Distillery ${stamp()}`;
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Save distillery" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: name }).getByRole("cell", { name: company, exact: true }),
  ).toBeVisible();
});

test("a category cannot be parented to its own descendant", async ({ page }) => {
  await page.goto("/admin/categories");
  await page.getByRole("button", { name: "Edit American Whiskey" }).click();

  await page.getByRole("combobox", { name: "Parent category" }).click();
  const picker = page.getByRole("listbox");
  // Bourbon sits under American Whiskey, so it cannot be American Whiskey's parent.
  await expect(picker.getByRole("option", { name: "Bourbon" })).toHaveCount(0);
  await expect(picker.getByRole("option", { name: "Rum", exact: true })).toBeVisible();
});

test("deleting a brand in use is blocked and explains why", async ({ page }) => {
  await page.goto("/admin/brands");
  await page.getByRole("button", { name: "Delete Pursuit Spirits" }).click();

  await expect(page.getByText(/\d+ labels? uses? this brand/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
});

test("edits an existing row and persists the change", async ({ page }) => {
  const city = `Louisville ${stamp()}`;
  await page.goto("/admin/stores");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Edit P.Club by Pursuit Spirits" }).click();
  // This seeded store is online, and the popup hides the place while Online is on.
  const online = dialog.getByRole("button", { name: "Online", exact: true });
  if ((await online.getAttribute("aria-pressed")) === "true") await online.click();
  await dialog.getByLabel("City").fill(city);
  await dialog.getByLabel("State").fill("ky");
  await dialog.getByLabel("Country").fill("United States");
  await dialog.getByRole("button", { name: "Save changes" }).click();

  // Saved as one tidy place: the state spelled out, the US left off.
  const location = `${city}, Kentucky`;
  await expect(page.getByRole("cell", { name: location, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("cell", { name: location, exact: true })).toBeVisible();
});

test("rejects a duplicate name with a readable message", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/finishes");
  await page.getByRole("button", { name: "Add finish" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill("French Oak");

  await expect(dialog.getByText(/already in your collection/i).first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Save finish/ })).toBeDisabled();
});

test("currency is set on Account and no longer on Configuration", async ({ page }) => {
  const currency = page.getByLabel("Currency", { exact: true });
  // The select saves as soon as it changes; wait for that request before reloading.
  const choose = async (code: string) => {
    await Promise.all([
      page.waitForResponse((response) => response.request().method() === "POST"),
      currency.selectOption(code),
    ]);
    await expect(currency).toBeEnabled();
  };

  await page.goto("/account");
  await choose("GBP");
  await page.reload();
  await expect(currency).toHaveValue("GBP");

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Configuration", level: 1 })).toBeVisible();
  await expect(currency).toHaveCount(0);

  // Put the throwaway account back on the default currency for the rest of the file.
  await page.goto("/account");
  await choose("USD");
  await page.reload();
  await expect(currency).toHaveValue("USD");
});

test("the old SSO and Email pages redirect to their sections on Users & sign-in", async ({ page }) => {
  await page.goto("/system/sso");
  await expect(page).toHaveURL(/\/system\/users/);
  await expect(page.getByRole("heading", { name: "Single sign-on", level: 2 })).toBeVisible();

  await page.goto("/system/email");
  await expect(page).toHaveURL(/\/system\/users/);
  await expect(page.getByRole("heading", { name: "Email", level: 2 })).toBeVisible();
});

test("members get 404 for the merged sign-in sections and their old URLs", async ({ page }) => {
  await signOut(page);
  await signIn(page, MEMBER.username);
  for (const path of ["/system/sso", "/system/email"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
  }
});
