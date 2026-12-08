import { expect, test, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** Unique per run, so repeated runs against the same database do not collide. Letters only and capitalised, so the popup's name tidying leaves it as typed. */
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

test("a brand is added with a company and the producer chip, edited in its popup, and keeps its notes", async ({ page }) => {
  const suffix = stamp();
  const company = `Brand Parent ${suffix}`;
  const otherCompany = `Brand Other ${suffix}`;
  const name = `Brand Alpha ${suffix}`;
  const slug = `brand-alpha-${suffix.toLowerCase()}`;
  const dialog = page.getByRole("dialog");
  await addCompany(page, company);
  await addCompany(page, otherCompany);

  await page.goto("/admin/brands");
  await page.getByRole("button", { name: "Add brand" }).first().click();
  await expect(dialog.getByRole("heading", { name: "Add brand" })).toBeVisible();
  await expect(dialog.getByLabel("URL Slug")).toHaveCount(0);
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await pickOption(page, dialog.getByRole("combobox", { name: /Company/ }), company);
  await dialog.getByRole("button", { name: "Non-distiller producer" }).click();
  await dialog.getByRole("button", { name: "Notes", exact: true }).click();
  await dialog.getByLabel("Notes", { exact: true }).fill("sourced");
  await dialog.getByRole("button", { name: "Save brand" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  await page.goto(`/brands/${slug}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit brand" })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: /Company/ })).toContainText(company);
  await expect(dialog.getByRole("button", { name: "Non-distiller producer" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByLabel("Notes", { exact: true })).toHaveValue("sourced");

  // Changing the company and turning the chip off both save, and the notes stay; read back through the full form.
  await pickOption(page, dialog.getByRole("combobox", { name: /Company/ }), otherCompany);
  await dialog.getByRole("button", { name: "Non-distiller producer" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("URL Slug")).toHaveValue(slug);
  await expect(dialog.getByLabel("Non-Distiller Producer")).not.toBeChecked();
  await expect(dialog.getByLabel("Notes")).toHaveValue("sourced");
  await expect(dialog.getByRole("combobox", { name: /Company/ })).toContainText(otherCompany);
});

test("a brand's Add details opens the company popup, returns the company, and Cancel leaves the brand intact", async ({ page }) => {
  const suffix = stamp();
  const typed = `Fresh Company ${suffix}`;
  const dialog = page.getByRole("dialog").first();
  await page.goto("/admin/brands");
  await page.getByRole("button", { name: "Add brand" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Brand Beta ${suffix}`);

  // Cancel the nested popup: the brand popup and what was typed in it are untouched.
  await dialog.getByRole("combobox", { name: /Company/ }).click();
  await page.locator("[cmdk-input]").fill(typed);
  await page.locator('[cmdk-item][data-value="__details__"]').click();
  const nested = page.getByRole("dialog").last();
  await expect(nested.getByRole("heading", { name: "Add company" })).toBeVisible();
  await nested.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(`Brand Beta ${suffix}`);

  // Save the nested popup: the new company becomes the brand's company.
  await dialog.getByRole("combobox", { name: /Company/ }).click();
  await page.locator("[cmdk-input]").fill(typed);
  await page.locator('[cmdk-item][data-value="__details__"]').click();
  await page.getByRole("dialog").last().getByRole("button", { name: "Save company" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1, { timeout: 20000 });
  await expect(dialog.getByRole("combobox", { name: /Company/ })).toContainText(typed);
});

async function addStore(page: Page, name: string) {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/stores");
  await page.getByRole("button", { name: "Add store" }).first().click();
  await expect(dialog.getByRole("heading", { name: "Add store" })).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByLabel("City").fill("Louisville");
  await dialog.getByLabel("State").fill("KY");
  await dialog.getByLabel("Website").fill("https://store.example.com");
  await dialog.getByRole("button", { name: "Notes", exact: true }).click();
  await dialog.getByLabel("Notes", { exact: true }).fill("store note");
  await dialog.getByRole("button", { name: "Save store" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
}

test("a store is added in its popup, and an unchanged edit keeps its place, website and notes", async ({ page }) => {
  const suffix = stamp();
  const name = `Store Alpha ${suffix}`;
  const slug = `store-alpha-${suffix.toLowerCase()}`;
  const dialog = page.getByRole("dialog");
  await addStore(page, name);
  await page.getByRole("button", { name: "Add store" }).first().click();
  await expect(dialog.getByLabel("URL Slug")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`/stores/${slug}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit store" })).toBeVisible();
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await expect(dialog.getByLabel("Website")).toHaveValue("https://store.example.com");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("URL Slug")).toHaveValue(slug);
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await expect(dialog.getByLabel("Website")).toHaveValue("https://store.example.com");
  await expect(dialog.getByLabel("Notes")).toHaveValue("store note");
});

test("turning Online on hides the place and still keeps the stored one", async ({ page }) => {
  const suffix = stamp();
  const name = `Store Beta ${suffix}`;
  const dialog = page.getByRole("dialog");
  await addStore(page, name);
  await page.goto(`/stores/store-beta-${suffix.toLowerCase()}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "Online", exact: true }).click();
  await expect(dialog.getByLabel("City")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("Online Retailer")).toBeChecked();
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
});

test("a store's rename from the list stays on the list; from its page it follows", async ({ page }) => {
  const suffix = stamp();
  const name = `Store Gamma ${suffix}`;
  const dialog = page.getByRole("dialog");
  await addStore(page, name);
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Store Delta ${suffix}`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page).toHaveURL("/admin/stores");
  await expect(page.getByRole("link", { name: `Store Delta ${suffix}` })).toBeVisible();

  await page.goto(`/stores/store-delta-${suffix.toLowerCase()}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Store Epsilon ${suffix}`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/stores/store-epsilon-${suffix.toLowerCase()}`, { timeout: 20000 });
});

const sql = () => postgres(process.env.DATABASE_URL ?? "", { max: 1, onnotice: () => {} });

async function addIngredient(page: Page, name: string, kind: string, family?: string) {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/ingredients");
  await page.getByRole("button", { name: "Add ingredient" }).first().click();
  await expect(dialog.getByRole("heading", { name: "Add ingredient" })).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("group", { name: "Kind" }).getByRole("button", { name: kind, exact: true }).click();
  if (family) await dialog.getByRole("group", { name: "Family" }).getByRole("button", { name: family, exact: true }).click();
  await dialog.getByRole("button", { name: "Save ingredient" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();
}

test("an ingredient is added with kind chips, and only a distillate asks for a family", async ({ page }) => {
  const suffix = stamp();
  const dialog = page.getByRole("dialog");
  await addIngredient(page, `Palm Sugar ${suffix}`, "Rum base");
  await expect(page.getByRole("row").filter({ hasText: `Palm Sugar ${suffix}` })).toContainText("Rum base");

  await page.getByRole("button", { name: "Add ingredient" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(`Pear Spirit ${suffix}`);
  await expect(dialog.getByRole("group", { name: "Family" })).toHaveCount(0);
  await dialog.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Distillate", exact: true }).click();
  // A distillate needs a family before it can be saved.
  await expect(dialog.getByText("Choose a family.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save ingredient" })).toBeDisabled();
  await dialog.getByRole("group", { name: "Family" }).getByRole("button", { name: "Pear", exact: true }).click();
  await dialog.getByRole("button", { name: "Save ingredient" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("row").filter({ hasText: `Pear Spirit ${suffix}` })).toContainText(/pear/i);
});

test("an ingredient is renamed from its page, and its kind cannot be changed there", async ({ page }) => {
  const suffix = stamp();
  const dialog = page.getByRole("dialog");
  await addIngredient(page, `Rename Me ${suffix}`, "Botanical");
  await page.getByRole("link", { name: `Rename Me ${suffix}` }).click();
  await expect(page).toHaveURL(/\/ingredients\/\d+$/);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit ingredient" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Kind" })).toHaveCount(0);
  await expect(dialog.getByText("Botanical", { exact: true })).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(`Renamed ${suffix}`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("heading", { name: `Renamed ${suffix}` })).toBeVisible();
});

test("a built-in ingredient shows why it cannot be edited, and a used distillate's family is read-only", async ({ page }) => {
  const suffix = stamp();
  const dialog = page.getByRole("dialog");
  const db = sql();
  try {
    await addIngredient(page, `Preset Stand-in ${suffix}`, "Rum base");
    // A name that is one of the app's presets makes the row built-in; the popup itself refuses to add such a name.
    await db`UPDATE ingredients SET name = 'Molasses' WHERE name = ${`Preset Stand-in ${suffix}`}`;
    // The list marks a locked row with a lock instead of a pencil, so the reason is reached from its page.
    await page.goto("/admin/ingredients");
    await expect(page.getByRole("button", { name: "Edit Molasses" })).toHaveCount(0);
    await page.getByRole("link", { name: "Molasses", exact: true }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(dialog.getByText("This comes with the app, so it can't be renamed.")).toBeVisible();
    await expect(dialog.getByLabel("Name", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Used by a label, a distillate's family cannot change, but its name can.
    await addIngredient(page, `Used Spirit ${suffix}`, "Distillate", "Grape");
    await db`INSERT INTO expression_ingredients (expression_id, ingredient_id)
             SELECT 1, id FROM ingredients WHERE name = ${`Used Spirit ${suffix}`}`;
    await page.goto("/admin/ingredients");
    await page.getByRole("button", { name: `Edit Used Spirit ${suffix}` }).click();
    await expect(dialog.getByRole("group", { name: "Family" }).getByRole("button", { name: "Pear", exact: true })).toBeDisabled();
    await expect(dialog.getByText(/1 label uses this ingredient/)).toBeVisible();
    await dialog.getByLabel("Name", { exact: true }).fill(`Used Spirit Two ${suffix}`);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden({ timeout: 20000 });
    await expect(page.getByRole("row").filter({ hasText: `Used Spirit Two ${suffix}` })).toBeVisible();
  } finally {
    await db.end();
  }
});
