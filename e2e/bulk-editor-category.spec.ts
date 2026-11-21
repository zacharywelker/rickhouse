import { expect, test } from "@playwright/test";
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
