import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";

/** Unique per run, so repeated runs against the same database do not collide. */
const stamp = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ mode: "serial" });

test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

/** Makes a finish through the list's add form and opens its page. */
async function openNewFinish(page: Page, name: string, slug: string) {
  await page.goto("/admin/finishes");
  await page.getByRole("button", { name: /^Add finish/i }).first().click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: /^Add finish/i }).last().click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto(`/finishes/${slug}`);
  await expect(page.locator("h1")).toHaveText(name);
}

test("a finish is edited in its popup, and an unchanged save does not trip its own duplicate warning", async ({ page }) => {
  const suffix = stamp();
  const name = `Popup Cask ${suffix}`;
  await openNewFinish(page, name, `popup-cask-${suffix}`);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /^Edit finish/i })).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(name);
  await dialog.getByRole("button", { name: "Wine", exact: true }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByText("Wine", { exact: true }).first()).toBeVisible();

  // Nothing changed: its own name must not count as a duplicate.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByText(/already in your collection/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
});

test("renaming a finish in its popup lands on the new URL", async ({ page }) => {
  const suffix = stamp();
  await openNewFinish(page, `Rename Cask ${suffix}`, `rename-cask-${suffix}`);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const newName = `Renamed Cask ${suffix}`;
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(newName);
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/finishes/renamed-cask-${suffix}`, { timeout: 20000 });
  await expect(page.locator("h1")).toHaveText(newName);
});

test("All fields opens the generic form", async ({ page }) => {
  const suffix = stamp();
  await openNewFinish(page, `Fields Cask ${suffix}`, `fields-cask-${suffix}`);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "All fields" }).click();
  await expect(page.getByRole("dialog").getByLabel("URL Slug")).toHaveValue(`fields-cask-${suffix}`);
});
