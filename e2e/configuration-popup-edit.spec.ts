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

/**
 * Makes a finish and opens its page. The list's Add popup tidies the name, so it is added tidy and then given the lower-case
 * word the tests want through "All fields" (the generic form stores what it is given): an unchanged edit must not re-case it.
 */
async function openNewFinish(page: Page, name: string, slug: string) {
  const dialog = page.getByRole("dialog");
  const tidy = name.replace(/\S+$/, (word) => word[0]!.toUpperCase() + word.slice(1));
  await page.goto("/admin/finishes");
  await page.getByRole("button", { name: /^Add finish/i }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(tidy);
  await dialog.getByRole("button", { name: "Other", exact: true }).click();
  await dialog.getByRole("button", { name: /^Save finish/i }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: `Edit ${tidy}` }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: /^Save finish/i }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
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
  // The popup tidies a name only when you change it: a stored lower-case word is not re-cased, and the URL does not move.
  await expect(page).toHaveURL(`/finishes/popup-cask-${suffix}`);
  await expect(page.locator("h1")).toHaveText(name);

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
  // A changed name is tidied as in the add popup.
  await expect(page.locator("h1")).toHaveText(new RegExp(`^${newName}$`, "i"));
});

test("All fields opens the generic form", async ({ page }) => {
  const suffix = stamp();
  await openNewFinish(page, `Fields Cask ${suffix}`, `fields-cask-${suffix}`);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "All fields" }).click();
  await expect(page.getByRole("dialog").getByLabel("URL Slug")).toHaveValue(`fields-cask-${suffix}`);
});

test("a distillery's popup keeps every field it does not change, and clears the one you empty", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/distilleries/bardstown-bourbon-company");

  // Fill fields the popup only carries (a custom slug) or tucks under More, through the full form.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit distillery" })).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Bardstown Bourbon Company");
  await dialog.getByRole("button", { name: "All fields" }).click();
  await dialog.getByLabel("URL Slug").fill("bardstown-custom");
  await dialog.getByLabel("Founded").fill("1901");
  await dialog.getByLabel("Notes").fill("a note to keep");
  await dialog.getByLabel("Other / Old Names").fill("Old Bardstown (1990–2000)");
  await dialog.getByRole("button", { name: "Save distillery" }).click();
  await page.waitForURL("**/distilleries/bardstown-custom", { timeout: 20000 });

  // Nothing changed in the popup: its own name is not a duplicate, and nothing it does not show is lost.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByLabel("Founded")).toHaveValue("1901");
  await expect(dialog.getByText(/already in your collection/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("URL Slug")).toHaveValue("bardstown-custom");
  await expect(dialog.getByLabel("Founded")).toHaveValue("1901");
  await expect(dialog.getByLabel("Notes")).toHaveValue("a note to keep");
  await expect(dialog.getByLabel("Other / Old Names")).toHaveValue("Old Bardstown (1990–2000)");
  await page.keyboard.press("Escape");

  // Emptying Notes in the popup clears it, and the older names stay.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Notes", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("Notes")).toHaveValue("");
  await expect(dialog.getByLabel("Other / Old Names")).toHaveValue("Old Bardstown (1990–2000)");
  await page.keyboard.press("Escape");

  // A new name regenerates the slug, and the page follows it.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Bardstown Renamed");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL("**/distilleries/bardstown-renamed", { timeout: 20000 });
  await expect(page.locator("h1")).toHaveText("Bardstown Renamed");
});

test("a mashbill is edited in its popup: a style is renamed, then turned into a recipe that round-trips", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  await page.goto("/mashbills/1");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Edit mashbill" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Generic", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("High Rye");
  // The built-in style carries its pick.
  await expect(dialog.getByLabel("Style", { exact: true })).toHaveValue("rye-recipe-bourbon/high-rye");

  // Unchanged, it saves as the same style.
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  // A style becomes a recipe: switch the style off and give it one ingredient.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  await dialog.getByPlaceholder("Corn").first().fill("Corn");
  await dialog.getByPlaceholder("%").first().fill("100");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByText("Corn").first()).toBeVisible();
  await expect(page.locator("dl > div").filter({ has: page.getByText("Style", { exact: true }) }).locator("dd")).toHaveText("Corn");

  // Reopened, the recipe is in the editor as it was saved, and an unchanged save keeps it.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Generic", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByPlaceholder("Corn").first()).toHaveValue("Corn");
  await expect(dialog.getByPlaceholder("%").first()).toHaveValue("100");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByPlaceholder("Corn").first()).toHaveValue("Corn");
  await page.keyboard.press("Escape");

  // Turning Generic off returned the field to Automatic: the old pick (High Rye) did not stay.
  await page.goto("/admin/mashbills");
  const row = page.locator("tbody tr").filter({ has: page.getByRole("cell", { name: "100% Corn", exact: true }) });
  await expect(row.getByRole("cell", { name: "Corn", exact: true })).toBeVisible();
  await page.goto("/mashbills/1");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const style = dialog.getByLabel("Style", { exact: true });
  await expect(style).toHaveValue("");
  await expect(style.locator("option").first()).toHaveText("Automatic: Corn");
});

test("the All fields form keeps a style picked with Generic on, and resets it when Generic is turned off", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  const style = dialog.getByLabel("Style", { exact: true });
  // The built-in Wheated (id 3) stands in for High Rye, which the test above turns into a recipe.
  await page.goto("/mashbills/3");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await style.selectOption({ label: "Wheated Bourbon · High wheat" });
  await dialog.getByRole("button", { name: "Save mashbill" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(style).toHaveValue("wheated-bourbon/high-wheat");
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(style).toHaveValue("wheated-bourbon/high-wheat");

  // Generic off: the pick goes, and the recipe is classified.
  await dialog.getByRole("checkbox", { name: "Generic" }).uncheck();
  await expect(style).toHaveValue("");
  await dialog.getByRole("button", { name: "Add an ingredient" }).click();
  await dialog.getByPlaceholder("Corn").first().fill("Corn");
  await dialog.getByPlaceholder("%").first().fill("79");
  await dialog.getByRole("button", { name: "Add an ingredient" }).click();
  await dialog.getByPlaceholder("Corn").nth(1).fill("Rye");
  await dialog.getByPlaceholder("%").nth(1).fill("10");
  await dialog.getByRole("button", { name: "Add an ingredient" }).click();
  await dialog.getByPlaceholder("Corn").nth(2).fill("Malted Barley");
  await dialog.getByPlaceholder("%").nth(2).fill("11");
  await expect(style.locator("option").first()).toHaveText("Automatic: Rye-recipe Bourbon · Traditional rye");
  await dialog.getByRole("button", { name: "Save mashbill" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  await page.goto("/admin/mashbills");
  const row = page.locator("tbody tr").filter({ has: page.getByRole("cell", { name: "79% Corn · 10% Rye · 11% Malted Barley", exact: true }) });
  await expect(row.getByRole("cell", { name: "Rye-recipe Bourbon · Traditional rye", exact: true })).toBeVisible();
});

test("turning Secret on from a Generic mashbill drops its pick", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  // The built-in Four Grain (id 5) is Generic with a stored pick.
  await page.goto("/mashbills/5");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByLabel("Style", { exact: true })).toHaveValue("four-grain-bourbon");
  await dialog.getByRole("button", { name: "Secret" }).click();
  await expect(dialog.getByLabel("Style", { exact: true })).toHaveValue("");
  await dialog.getByPlaceholder("Corn").first().fill("Corn");
  await dialog.getByPlaceholder("%").first().fill("100");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });

  await page.goto("/admin/mashbills");
  const row = page.locator("tbody tr").filter({ has: page.getByRole("cell", { name: "Four Grain", exact: true }) });
  await expect(row.getByRole("cell", { name: "Corn", exact: true })).toBeVisible();
});
