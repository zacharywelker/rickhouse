import { expect, test, type Locator, type Page } from "@playwright/test";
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

/** Picks an existing option in a reference picker. */
async function pickOption(page: Page, picker: Locator, name: string) {
  await picker.click();
  await page.locator("[cmdk-input]").fill(name);
  await page
    .locator('[cmdk-item]:not([data-value="__create__"]):not([data-value="__details__"])')
    .filter({ hasText: name })
    .first()
    .click();
}

async function addCompany(page: Page, name: string, parent?: string, more?: { place?: boolean; website?: string; notes?: string }) {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/companies");
  await page.getByRole("button", { name: "Add company" }).first().click();
  await expect(dialog.getByRole("heading", { name: "Add company" })).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  if (parent) await pickOption(page, dialog.getByRole("combobox", { name: /Parent company/ }), parent);
  if (more?.place) {
    await dialog.getByRole("button", { name: "Place", exact: true }).click();
    await dialog.getByLabel("City").fill("Louisville");
    await dialog.getByLabel("State").fill("KY");
  }
  if (more?.website) {
    await dialog.getByRole("button", { name: "Website", exact: true }).click();
    await dialog.getByLabel("Website").fill(more.website);
  }
  if (more?.notes) {
    await dialog.getByRole("button", { name: "Notes", exact: true }).click();
    await dialog.getByLabel("Notes", { exact: true }).fill(more.notes);
  }
  await dialog.getByRole("button", { name: "Save company" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
}

test("a company is added with a parent, edited in its popup, and keeps what it does not change", async ({ page }) => {
  const suffix = stamp();
  const parent = `Parent Holdings ${suffix}`;
  const child = `Child Spirits ${suffix}`;
  const slug = `child-spirits-${suffix.toLowerCase()}`;
  const dialog = page.getByRole("dialog");

  await addCompany(page, parent);
  await page.getByRole("button", { name: "Add company" }).first().click();
  // The popup, not the generic form: no URL slug field.
  await expect(dialog.getByLabel("URL Slug")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await addCompany(page, child, parent, { place: true, website: "https://child.example.com", notes: "kept note" });
  await page.goto(`/companies/${slug}`);

  // Edit shows what was saved; an unchanged save changes nothing, read back through the full form.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit company" })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: /Parent company/ })).toContainText(parent);
  await expect(dialog.getByLabel("Website")).toHaveValue("https://child.example.com");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("URL Slug")).toHaveValue(slug);
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await expect(dialog.getByLabel("Website")).toHaveValue("https://child.example.com");
  await expect(dialog.getByLabel("Notes")).toHaveValue("kept note");
  await page.keyboard.press("Escape");

  // Clearing the website clears it and leaves the rest.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Website").fill("");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("Website")).toHaveValue("");
  await expect(dialog.getByLabel("Notes")).toHaveValue("kept note");
});

test("a company cannot own itself, and a loop is refused with the popup left open", async ({ page }) => {
  const suffix = stamp();
  const top = `Top Holdings ${suffix}`;
  const under = `Under Holdings ${suffix}`;
  const dialog = page.getByRole("dialog");
  await addCompany(page, top);
  await addCompany(page, under, top);

  await page.goto(`/companies/top-holdings-${suffix.toLowerCase()}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const picker = dialog.getByRole("combobox", { name: /Parent company/ });
  // Itself is not offered.
  await picker.click();
  await page.locator("[cmdk-input]").fill(top);
  await expect(page.locator('[cmdk-item]:not([data-value="__create__"]):not([data-value="__details__"])').filter({ hasText: top })).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Its own child is offered, and the server refuses the loop.
  await pickOption(page, picker, under);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByText(/cannot own itself/i)).toBeVisible();
  await expect(dialog).toBeVisible();
});

test("the parent picker's Add details opens the company popup and returns the new company", async ({ page }) => {
  const suffix = stamp();
  const outer = `Outer Co ${suffix}`;
  const inner = `Inner Co ${suffix}`;
  const dialog = page.getByRole("dialog").first();
  await page.goto("/admin/companies");
  await page.getByRole("button", { name: "Add company" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(outer);
  await dialog.getByRole("combobox", { name: /Parent company/ }).click();
  await page.locator("[cmdk-input]").fill(inner);
  await page.locator('[cmdk-item][data-value="__details__"]').click();
  const nested = page.getByRole("dialog").last();
  await expect(nested.getByRole("heading", { name: "Add company" })).toBeVisible();
  await expect(nested.getByLabel("Name", { exact: true })).toHaveValue(inner);
  await nested.getByRole("button", { name: "Save company" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1, { timeout: 20000 });
  // The outer popup is still open, with what was typed and the new company chosen as its parent.
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(outer);
  await expect(dialog.getByRole("combobox", { name: /Parent company/ })).toContainText(inner);
});
