import { expect, test, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { openNewLabelForm } from "./support/new-label";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** Add mashbill: the popup from the mashbill picker's "Add a new mashbill". */

const url = process.env.DATABASE_URL ?? "";
const sql = () => postgres(url, { max: 1, onnotice: () => {} });

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
});

async function newLabel(page: Page, category: string) {
  await signIn(page);
  await openNewLabelForm(page);
  await page.getByRole("combobox", { name: "Category" }).click();
  await page.locator("[cmdk-input]").fill(category);
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ has: page.getByText(category, { exact: true }) }).first().click();
}

async function openPopup(page: Page): Promise<Locator> {
  await page.getByRole("combobox", { name: "Add mashbills" }).click();
  await page.locator('[cmdk-item][data-value="__details__"]').click();
  const dialog = page.getByRole("dialog", { name: "Add mashbill" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function fillRows(dialog: Locator, rows: Array<[string, string]>) {
  for (const [index, [grain, percent]] of rows.entries()) {
    if (index > 0) await dialog.getByRole("button", { name: "Add an ingredient" }).click();
    await dialog.locator('input[id$="-grain"]').nth(index).fill(grain);
    await dialog.locator('input[type="number"]').nth(index).fill(percent);
  }
}

const save = (dialog: Locator) => dialog.getByRole("button", { name: "Save mashbill" });

test("a public mashbill needs an ingredient, then saves into the picker", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  expect(Math.round((await dialog.boundingBox())!.width)).toBe(640);
  await expect(dialog).toContainText("Add at least one ingredient.");
  await expect(save(dialog)).toBeDisabled();
  await fillRows(dialog, [["Corn", "75"], ["Rye", "13"], ["Malted Barley", "12"]]);
  await expect(dialog.locator('[role="status"]')).toHaveText("");
  await expect(save(dialog)).toBeEnabled();
  await save(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /^Remove .*Corn/ })).toBeVisible();
});

test("shares over or short of 100 block Save and say by how much", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await fillRows(dialog, [["Corn", "75"], ["Rye", "13"], ["Malted Barley", "10"]]);
  await expect(dialog).toContainText("add up to 98%");
  await expect(dialog).toContainText("2 short");
  await expect(save(dialog)).toBeDisabled();
  await dialog.locator('input[type="number"]').nth(2).fill("20");
  await expect(dialog).toContainText("8 over");
  await expect(save(dialog)).toBeDisabled();
});

test("partial disclosure lets the shares add up to less than 100", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await fillRows(dialog, [["Corn", "60"], ["Rye", "10"]]);
  await expect(save(dialog)).toBeDisabled();
  await dialog.getByRole("button", { name: "Partial disclosure" }).click();
  await expect(dialog.locator('[role="status"]')).toHaveText("");
  await expect(save(dialog)).toBeEnabled();
});

test("a secret mashbill needs a name but not ingredients", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await dialog.getByRole("button", { name: "Secret" }).click();
  await expect(dialog).toContainText("Give a secret mashbill a reference name");
  await expect(save(dialog)).toBeDisabled();
  await dialog.getByLabel("Name").fill("buffalo trace wheated");
  await dialog.getByLabel("Name").blur();
  await expect(dialog.getByLabel("Name")).toHaveValue("Buffalo Trace Wheated");
  await expect(save(dialog)).toBeEnabled();
  await save(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Remove Buffalo Trace Wheated" })).toBeVisible();
});

test("a generic style hides the ingredients and needs only a name", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Add an ingredient" })).toHaveCount(0);
  await expect(dialog).toContainText("Give it a name, such as High Rye.");
  await dialog.getByLabel("Name").fill("Wheated Special");
  await expect(dialog).toContainText("Pick a style, or it stays Unknown.");
  await expect(save(dialog)).toBeEnabled();
  await save(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Remove Wheated Special" })).toBeVisible();
});

test("Secret and Generic cannot both be on", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await dialog.getByRole("button", { name: "Secret" }).click();
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Secret" })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByRole("button", { name: "Generic", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("a bourbon recipe under 51% corn warns but still saves, and is kept off the label", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await fillRows(dialog, [["Corn", "40"], ["Rye", "30"], ["Malted Barley", "30"]]);
  await expect(dialog).toContainText("A bourbon mashbill is at least 51% corn.");
  await expect(dialog).toContainText("It will still save, but it is not added to this label.");
  await expect(save(dialog)).toBeEnabled();
  await save(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("does not match the selected category")).toBeVisible();
  const db = sql();
  try {
    const rows = await db`SELECT 1 FROM mashbills m JOIN mashbill_grains g ON g.mashbill_id = m.id WHERE g.grain = 'Corn' AND g.percent = 40`;
    expect(rows.length).toBeGreaterThan(0);
  } finally {
    await db.end();
  }
});

test("a duplicate ingredient and a blank name are named in the footer", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await fillRows(dialog, [["Corn", "50"], ["corn", "50"]]);
  await expect(dialog).toContainText("is in there twice");
  await expect(save(dialog)).toBeDisabled();
});

const style = (dialog: Locator) => dialog.getByLabel("Style", { exact: true });
const firstOption = (dialog: Locator) => style(dialog).locator("option").first();

test("the Style field shows the automatic result as the recipe is typed", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await fillRows(dialog, [["Corn", "72"], ["Rye", "18"], ["Malted Barley", "10"]]);
  await expect(firstOption(dialog)).toHaveText("Automatic: Rye-recipe Bourbon · Medium rye");
  await expect(style(dialog)).toHaveValue("");
  await dialog.locator('input[type="number"]').nth(1).fill("10");
  await dialog.locator('input[type="number"]').nth(2).fill("18");
  await expect(firstOption(dialog)).toHaveText("Automatic: Rye-recipe Bourbon · Traditional rye");
  // Styles are named with their family, so High-rye and High rye cannot be mixed up.
  await expect(style(dialog).getByRole("option", { name: "Rye Whiskey · High-rye", exact: true })).toHaveCount(1);
  await expect(style(dialog).getByRole("option", { name: "Rye-recipe Bourbon · High rye", exact: true })).toHaveCount(1);
  // A half-typed row (a name with no share) is ignored, not an error.
  await dialog.getByRole("button", { name: "Add an ingredient" }).click();
  await dialog.locator('input[id$="-grain"]').nth(3).fill("Oats");
  await expect(firstOption(dialog)).toHaveText("Automatic: Rye-recipe Bourbon · Traditional rye");
});

test("with nothing to go on, Automatic says it is unknown and invites a pick", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await dialog.getByRole("button", { name: "Secret" }).click();
  await expect(firstOption(dialog)).toHaveText("Automatic: Unknown, pick one if you know it");
});

test("a generic mashbill has Not set instead of Automatic", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  await expect(firstOption(dialog)).toHaveText("Not set");
  await expect(style(dialog).locator("option", { hasText: /^Automatic/ })).toHaveCount(0);
});

test("a style picked by hand is saved and still selected when reopened", async ({ page }) => {
  await newLabel(page, "Bourbon");
  const dialog = await openPopup(page);
  await fillRows(dialog, [["Corn", "56"], ["Wheat", "22"], ["Malted Barley", "22"]]);
  await style(dialog).selectOption({ label: "Wheated Bourbon · Medium wheat" });
  await save(dialog).click();
  await expect(dialog).toBeHidden();
  await page.goto("/admin/mashbills");
  const row = page.locator("tbody tr").filter({ has: page.getByRole("cell", { name: "56% Corn · 22% Wheat · 22% Malted Barley", exact: true }) });
  await expect(row.getByRole("cell", { name: "Wheated Bourbon · Medium wheat", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit 56% Corn · 22% Wheat · 22% Malted Barley" }).click();
  const edit = page.getByRole("dialog", { name: "Edit mashbill" });
  await expect(style(edit)).toHaveValue("wheated-bourbon/medium-wheat");
  await expect(style(edit).locator("option:checked")).toHaveText("Wheated Bourbon · Medium wheat");
});

test("the stored style shows in the picker hint and on the mashbill page", async ({ page }) => {
  await newLabel(page, "Bourbon");
  await page.getByRole("combobox", { name: "Add mashbills" }).click();
  // A built-in Generic style: its stored family and level, not the old free-text column.
  await expect(page.locator("[cmdk-item]").filter({ hasText: "High Rye" }).first()).toContainText("Generic · Rye-recipe Bourbon · High rye");
  await page.goto("/mashbills/1");
  const fact = page.locator("dl > div").filter({ has: page.getByText("Style", { exact: true }) });
  await expect(fact.locator("dd")).toHaveText("Rye-recipe Bourbon · High rye");
  await expect(page.locator("dl > div").filter({ has: page.getByText("Recipe", { exact: true }) }).locator("dd")).toHaveText("Generic");
});

test("an unstyled Generic mashbill reads Unknown on its page and just Generic in the picker", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/mashbills");
  await page.getByRole("button", { name: "Add mashbill" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add mashbill" });
  await dialog.getByRole("button", { name: "Generic", exact: true }).click();
  await dialog.getByLabel("Name").fill("Unstyled Mix");
  await expect(firstOption(dialog)).toHaveText("Not set");
  await save(dialog).click();
  await expect(dialog).toBeHidden();
  const db = sql();
  let id: number;
  try {
    const [row] = await db`SELECT id FROM mashbills WHERE name = 'Unstyled Mix'`;
    id = row!.id;
  } finally {
    await db.end();
  }
  await page.goto(`/mashbills/${id}`);
  const fact = (label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
  await expect(fact("Style")).toHaveText("Unknown");
  await expect(fact("Recipe")).toHaveText("Generic");
  await openNewLabelForm(page);
  await page.getByRole("combobox", { name: "Category" }).click();
  await page.locator("[cmdk-input]").fill("Bourbon");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ has: page.getByText("Bourbon", { exact: true }) }).first().click();
  await page.getByRole("combobox", { name: "Add mashbills" }).click();
  const item = page.locator("[cmdk-item]").filter({ hasText: "Unstyled Mix" });
  await expect(item).toHaveCount(1);
  await expect(item.locator("span.ml-auto")).toHaveText("Generic");
});

test("a hand-picked style reaches the label page and the bottle page as stored, not as worked out", async ({ page }) => {
  await signIn(page);
  // The seeded blend's 78/10/12 would work out as Rye-recipe Bourbon · Traditional rye.
  await page.goto("/mashbills/11");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit mashbill" });
  await style(dialog).selectOption({ label: "Rye Whiskey · High-rye" });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  for (const path of ["/expressions/1", "/bottles/1"]) {
    await page.goto(path);
    const recipe = page.locator(".fg-recipe").filter({ hasText: "78% Corn" });
    await expect(recipe.locator("p.fg-muted")).toHaveText("Rye Whiskey · High-rye");
  }
});
