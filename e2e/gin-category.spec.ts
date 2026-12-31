import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** A category whose Spirit Type is Gin but which does not sit under Gin has no ingredient lists, and must still carry a label's mashbills. */

const NAME = "Barrel Rested Gin";
const sql = () => postgres(process.env.DATABASE_URL ?? "", { max: 1, onnotice: () => {} });

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  const db = sql();
  try {
    await db`INSERT INTO categories (name, slug, field_group, sort_order) VALUES (${NAME}, 'barrel-rested-gin', 'gin', 99)`;
  } finally {
    await db.end();
  }
});

async function choose(page: Page, box: string, text: string) {
  await page.getByRole("combobox", { name: box }).click();
  await page.locator("[cmdk-input]").fill(text);
  await page.locator('[cmdk-item]:not([data-value="__create__"])').filter({ hasText: text }).first().click();
}

/** A saved label's category, and how many mashbills it has. */
const saved = async (labelId: number) => {
  const db = sql();
  try {
    return (await db<{ category: string; mashbills: number }[]>`
      SELECT c.name AS category, (SELECT count(*)::int FROM expression_mashbills m WHERE m.expression_id = e.id) AS mashbills
        FROM expressions e JOIN categories c ON c.id = e.category_id WHERE e.id = ${labelId}`)[0];
  } finally {
    await db.end();
  }
};

test("a saved label moved to such a category keeps its mashbills", async ({ page }) => {
  await signIn(page);
  expect(await saved(1)).toEqual({ category: "Bourbon", mashbills: 3 });
  await page.goto("/expressions/1/edit");
  await choose(page, "Category", NAME);
  await page.getByRole("button", { name: "Save", exact: false }).last().click();
  await page.waitForURL(/\/expressions\/1$/, { timeout: 20000 });
  expect(await saved(1)).toEqual({ category: NAME, mashbills: 3 });
});

test("a new label moved to such a category before it is saved keeps its mashbills", async ({ page }) => {
  await signIn(page);
  for (const look of ["new", "old"]) { // the data sheet and the older form
    await page.goto(`/expressions/new?look=${look}`);
    await page.getByRole("option", { name: "New label", exact: true }).click();
    await choose(page, "Category", "Bourbon");
    await choose(page, "Brand", "Pursuit Spirits");
    await page.getByLabel("Label Name").fill(`Gin Switch ${look}`);
    await choose(page, "Add mashbills", "78% Corn");
    await choose(page, "Category", NAME);
    await page.getByRole("button", { name: "Create Label", exact: true }).click();
    await expect(page).toHaveURL(/\/expressions\/\d+$/);
    expect(await saved(Number(page.url().split("/").pop())), look).toEqual({ category: NAME, mashbills: 1 });
  }
});
