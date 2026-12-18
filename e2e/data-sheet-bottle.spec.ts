import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** The data-sheet look of the bottle form (phase 4C): rows of chips, a More line, a pinned Save. */

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
});

/** A fact set straight in the database, where the test is about what a save leaves alone, not about typing it. */
async function sql(run: (db: postgres.Sql) => Promise<unknown>) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    await run(db);
  } finally {
    await db.end();
  }
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the bottle form is rows of chips with a More line", async ({ page }) => {
  await page.goto("/bottles/1/edit?look=new");
  await expect(page.getByText("Bought", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Which one", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Where it lives" })).toBeVisible();
  await expect(page.getByText("More:", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Single barrel", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notes", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Unique specs", exact: true })).toBeVisible();
});

test("a price typed on the sheet saves and reads back the same", async ({ page }) => {
  await page.goto("/bottles/1/edit?look=new");
  // An unset fact is a dashed + chip; it opens its input on click.
  const addPrice = page.getByRole("button", { name: "Add Price", exact: true });
  if (await addPrice.count()) await addPrice.click();
  await page.getByLabel("Price", { exact: true }).fill("71.5");
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"));
  await page.goto("/bottles/1/edit?look=new");
  // Typed as 71.5 and shown as typed.
  await expect(page.getByLabel("Price", { exact: true })).toHaveValue("71.5");
});

test("More opens a row, and a row with a value is already open", async ({ page }) => {
  await page.goto("/bottles/1/edit?look=new");
  await page.getByRole("button", { name: "Single barrel", exact: true }).click();
  // By name, not label: the row is a group captioned "Single barrel" now, and a label query matches that too.
  const checkbox = page.locator('input[name="isSingleBarrel"]');
  await expect(checkbox).toBeVisible();
  await expect(page.getByRole("button", { name: "Single barrel", exact: true })).toHaveCount(0);
  // The checkbox is sr-only; its chip label is what the user clicks.
  await page.locator("label", { hasText: /single barrel/i }).first().click();
  await expect(checkbox).toBeChecked();
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"));
  await page.goto("/bottles/1/edit?look=new");
  // The server renders the old look first; the new one appears once the page has loaded.
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.getByRole("button", { name: "Single barrel", exact: true })).toHaveCount(0);
  await expect(page.locator('input[name="isSingleBarrel"]')).toBeChecked();
});

test("Save is pinned at the top", async ({ page }) => {
  await page.goto("/bottles/1/edit?look=new");
  const save = page.getByRole("button", { name: "Save bottle", exact: true });
  await expect(save).toBeVisible();
  // A short window makes the page scroll; the bar stays at the top of the window.
  await page.setViewportSize({ width: 864, height: 360 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(save).toBeVisible();
  const after = await save.boundingBox();
  expect(after?.y ?? Infinity).toBeLessThan(80);
  expect(after?.y ?? -1).toBeGreaterThanOrEqual(0);
});

test("the old form is still there behind ?look=old on /bottles/new, the edit page is always the sheet, and the new look is the default", async ({ page }) => {
  await page.goto("/bottles/new?look=old");
  await expect(page.getByRole("heading", { name: "Add a bottle" })).toBeVisible();
  await expect(page.getByLabel("Price Paid", { exact: true })).toBeVisible();
  // The edit page has no old form: ?look=old still gives the sheet.
  await page.goto("/bottles/1/edit?look=old");
  await expect(page.getByRole("heading", { name: "Edit bottle" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The Bottle" })).toBeVisible();
  await expect(page.getByLabel("Price Paid", { exact: true })).toHaveCount(0);
  await page.goto("/bottles/1/edit?look=new");
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.getByRole("button", { name: "Back to the old look" })).toHaveCount(0);
});

test("the Add bottle page takes the new look: a chosen label's bottle is rows, Save is pinned, and it saves", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Pursuit Double Oak");
  await expect(page.getByRole("option", { name: /Double Oak Spirit/ })).toBeVisible();
  await search.press("Enter");
  await expect(page.getByText(/You have \d+ bottle/)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await page.getByRole("button", { name: "Add Price", exact: true }).click();
  await page.getByLabel("Price", { exact: true }).fill("74.99");
  await page.getByRole("button", { name: "Single barrel", exact: true }).click();
  await page.locator("label", { hasText: /private selection/i }).first().click();
  const save = page.getByRole("button", { name: "Save bottle", exact: true });
  await page.setViewportSize({ width: 864, height: 360 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect((await save.boundingBox())?.y ?? Infinity).toBeLessThan(80);
  await save.click();
  await expect(page).toHaveURL(/\/bottles\/\d+(\?.*)?$/);
});

test("an override that only lives in a closed row survives an unrelated save", async ({ page }) => {
  // Months alone (no years) used to leave "This bottle differs" closed, and a closed row is not posted.
  await sql((db) => db`UPDATE bottles SET age_months = 7 WHERE id = 1`);
  await page.goto("/bottles/1/edit?look=new");
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.locator('input[name="ageMonths"]')).toHaveValue("7");
  await page.getByRole("button", { name: "Save bottle", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"));
  await page.goto("/bottles/1/edit?look=new");
  await expect(page.locator('input[name="ageMonths"]')).toHaveValue("7");
});

test("text chips offer the history suggestions", async ({ page }) => {
  // Seed a location, so there is history to suggest.
  await sql((db) => db`UPDATE bottles SET location = 'Basement shelf 3' WHERE id = 1`);
  await page.goto("/bottles/1/edit?look=new");
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  await expect(page.locator('input[name="location"]')).toHaveAttribute("list", /suggestions$/);
  await expect(page.locator('datalist[id$="location-suggestions"] option[value="Basement shelf 3"]')).toHaveCount(1);
});

test("the one-page Add bottle in the new look: search first, then a numbered sheet with the title in the pinned bar", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  // Search-first, as ever: no Save until a label is chosen or a new one started, and the title is in the bar.
  await expect(page.getByRole("heading", { level: 1, name: "Add a bottle" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /The Label/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save/ })).toHaveCount(0);
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Zzz Not A Real Label");
  await page.getByRole("option", { name: /^New label/ }).click();
  // The zone heading is the edit sheet's; the note about the new label is its scope line, with "Back to search".
  await expect(page.getByRole("heading", { level: 2, name: "The Label", exact: true })).toBeVisible();
  await expect(page.getByText(/new, from/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /The Bottle/ })).toBeVisible();
  const save = page.getByRole("button", { name: "Save label and bottle", exact: true });
  await expect(save).toBeVisible();
  // The title and Save share the pinned bar.
  const [h1, button] = [await page.getByRole("heading", { level: 1 }).boundingBox(), await save.boundingBox()];
  expect(Math.abs((h1?.y ?? 0) - (button?.y ?? 999))).toBeLessThan(40);
  // "Back to search" is in the scope line and returns to the search box.
  await page.getByRole("button", { name: "Back to search", exact: true }).click();
  await expect(search).toBeVisible();
  // The old look is untouched: the numbered headings and the trying-out note.
  await page.goto("/bottles/add?look=old");
  await expect(page.getByText("Search everything on the bottle in your hand", { exact: false })).toBeVisible();
});

test("the vintages editor says what a blank box uses, and the bottle's section is Which one", async ({ page }) => {
  await page.goto("/expressions/1/edit?look=old");
  await expect(page.getByText(/A blank box uses the label's: .*proof/)).toBeVisible();
  await page.goto("/bottles/1/edit?look=new");
  await expect(page.getByText("Which one", { exact: true }).first()).toBeVisible();
});
