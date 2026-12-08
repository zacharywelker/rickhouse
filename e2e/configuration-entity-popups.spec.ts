import { expect, test } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";

/** Unique per run, so repeated runs against the same database do not collide. Letters only and capitalised, so the popup's name tidying leaves it as typed. */
const stamp = () => {
  const letters = Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6).padEnd(6, "x");
  return letters[0]!.toUpperCase() + letters.slice(1);
};

test.describe.configure({ mode: "serial" });

test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the list's Add opens the finish popup, and the pencil opens it filled", async ({ page }) => {
  const name = `List Cask ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/finishes");
  await page.getByRole("button", { name: /^Add finish/i }).first().click();
  await expect(dialog.getByRole("heading", { name: /^Add finish/i })).toBeVisible();
  // The generic form also says "Add finish / cask type"; the popup is the one with the Type chips.
  await expect(dialog.getByRole("group", { name: "Type" })).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Other", exact: true }).click();
  await dialog.getByRole("button", { name: /^Save finish/i }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: new RegExp(`^${name}$`, "i") }) });
  await expect(row).toBeVisible();

  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await expect(dialog.getByRole("heading", { name: /^Edit finish/i })).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(name);
  await dialog.getByRole("button", { name: "Wine", exact: true }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(row.getByText(/wine/i)).toBeVisible();
});

test("a rename from the list stays on the list; from the entity page it follows the new URL", async ({ page }) => {
  const suffix = stamp();
  const name = `Move Cask ${suffix}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/finishes");
  await page.getByRole("button", { name: /^Add finish/i }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Other", exact: true }).click();
  await dialog.getByRole("button", { name: /^Save finish/i }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  // The list pencil: the new name appears in the list and the page does not move.
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Moved Cask ${suffix}`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("link", { name: new RegExp(`^Moved Cask ${suffix}$`, "i") })).toBeVisible();
  await expect(page).toHaveURL("/admin/finishes");

  // The entity page: the same kind of rename follows the page to its new URL.
  await page.goto(`/finishes/moved-cask-${suffix.toLowerCase()}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Followed Cask ${suffix}`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/finishes/followed-cask-${suffix.toLowerCase()}`, { timeout: 20000 });
});

test("All fields from the list pencil opens the generic form", async ({ page }) => {
  const name = `Fields Cask ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/finishes");
  await page.getByRole("button", { name: /^Add finish/i }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Other", exact: true }).click();
  await dialog.getByRole("button", { name: /^Save finish/i }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("URL Slug")).toHaveValue(/^fields-cask-/);
});

test("a cooperage is added and edited in its popup", async ({ page }) => {
  const suffix = stamp();
  const name = `Popup Barrel ${suffix}`;
  const slug = `popup-barrel-${suffix.toLowerCase()}`;
  const dialog = page.getByRole("dialog");

  await page.goto("/admin/cooperages");
  await page.getByRole("button", { name: "Add cooperage" }).first().click();
  await expect(dialog.getByRole("heading", { name: "Add cooperage" })).toBeVisible();
  // The generic form has a URL slug field; the popup does not.
  await expect(dialog.getByLabel("URL Slug")).toHaveCount(0);
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Notes", exact: true }).click();
  await dialog.getByLabel("Notes", { exact: true }).fill("from the popup");
  await dialog.getByRole("button", { name: "Save cooperage" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("link", { name })).toBeVisible();

  // Its page: Edit opens the popup with the note showing; an unchanged save leaves the URL and the note alone.
  await page.goto(`/cooperages/${slug}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit cooperage" })).toBeVisible();
  await expect(dialog.getByLabel("Notes", { exact: true })).toHaveValue("from the popup");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page).toHaveURL(`/cooperages/${slug}`);

  // Emptying the note clears it.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Notes", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("Notes")).toHaveValue("");
  await page.keyboard.press("Escape");

  // A rename from the page follows the new URL.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Renamed Barrel ${suffix}`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/cooperages/renamed-barrel-${suffix.toLowerCase()}`, { timeout: 20000 });
});
