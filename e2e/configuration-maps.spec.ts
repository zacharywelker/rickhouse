import { expect, test } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** Unique per run; letters only and capitalised so the popup's name tidying leaves it as typed. */
const stamp = () => {
  const letters = Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6).padEnd(6, "x");
  return letters[0]!.toUpperCase() + letters.slice(1);
};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("a cooperage's place is added in its popup, shows in the list, and reads back in both forms", async ({ page }) => {
  const suffix = stamp();
  const name = `Place Barrel ${suffix}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/cooperages");
  await page.getByRole("button", { name: "Add cooperage" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Place", exact: true }).click();
  await dialog.getByLabel("City").fill("Louisville");
  await dialog.getByLabel("State").fill("KY");
  await dialog.getByRole("button", { name: "Save cooperage" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Louisville, Kentucky");

  await page.goto(`/cooperages/place-barrel-${suffix.toLowerCase()}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await expect(dialog.getByLabel("State")).toHaveValue("Kentucky");
});
