import { expect, test, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase, seedTournamentField } from "./support/tournament-field";

/** Opening a row's own page in a new tab: Option/Alt+Enter, the Details pane's link and the right-click menu. */

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  await seedTournamentField();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.goto("/bulk-editor");
  await expect(page.getByRole("grid", { name: "Bulk editor" })).toBeVisible();
  // Which rows exist depends on the view, and it is remembered in the browser; start from both on.
  await page.evaluate(() => window.localStorage.removeItem("bulk-editor:view"));
  await page.reload();
  await expect(page.getByRole("grid", { name: "Bulk editor" })).toBeVisible();
});

const sheet = (page: Page) => page.getByRole("grid", { name: "Bulk editor" });
const menu = (page: Page) => page.getByRole("menu");
const rowOf = (page: Page, label: string): Locator => sheet(page).locator("tbody tr", { hasText: label });

async function col(page: Page, header: string): Promise<number> {
  const names = await sheet(page).locator("thead tr:last-child th").allTextContents(); // textContent: innerText would be the uppercased text the headers are drawn in
  const index = names.findIndex((name) => name.trim() === header);
  expect(index, `no "${header}" column`).toBeGreaterThanOrEqual(0);
  return index;
}
const labelCell = async (page: Page, label: string) => rowOf(page, label).locator("td").nth(await col(page, "Label"));
async function active(page: Page): Promise<{ row: number; col: number } | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el?.matches("td[data-r]") ? { row: Number(el.dataset.r), col: Number(el.dataset.c) } : null;
  });
}

/** A seeded label's id and its bottle's id, from the database. */
async function idsOf(label: string): Promise<{ labelId: number; bottleId: number }> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    const [row] = await sql<{ label_id: number; bottle_id: number }[]>`
      SELECT e.id AS label_id, b.id AS bottle_id FROM expressions e JOIN bottles b ON b.expression_id = e.id WHERE e.name = ${label} LIMIT 1`;
    return { labelId: row!.label_id, bottleId: row!.bottle_id };
  } finally {
    await sql.end();
  }
}

/** Whether a new tab opens within a moment of `act`. */
async function opensATab(page: Page, act: () => Promise<void>): Promise<boolean> {
  const opened = page.context().waitForEvent("page").then(() => true, () => false);
  await act();
  return Promise.race([opened, page.waitForTimeout(700).then(() => false)]);
}

test("Alt+Enter on a bottle row opens the bottle's page in a new tab and leaves the sheet as it was", async ({ page }) => {
  const { bottleId } = await idsOf("Quillon");
  const cell = await labelCell(page, "Quillon");
  await cell.click();
  const before = await active(page);
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.keyboard.press("Alt+Enter")]);
  await expect(tab).toHaveURL(new RegExp(`/bottles/${bottleId}$`));
  expect(new URL(page.url()).pathname).toBe("/bulk-editor");
  expect(await active(page)).toEqual(before);
});

test("in the Labels-only view Alt+Enter opens the label's page", async ({ page }) => {
  const { labelId } = await idsOf("Brevard");
  await page.getByRole("button", { name: "Bottles", exact: true }).click();
  const cell = await labelCell(page, "Brevard");
  await cell.click();
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.keyboard.press("Alt+Enter")]);
  await expect(tab).toHaveURL(new RegExp(`/expressions/${labelId}$`));
});

test("the Details pane links to the row's page, in a new tab", async ({ page }) => {
  const { bottleId, labelId } = await idsOf("Tamsin");
  await (await labelCell(page, "Tamsin")).click();
  const link = page.getByRole("link", { name: "Open bottle page" });
  await expect(link).toHaveAttribute("href", `/bottles/${bottleId}`);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);

  await page.getByRole("button", { name: "Bottles", exact: true }).click();
  await (await labelCell(page, "Tamsin")).click();
  await expect(page.getByRole("link", { name: "Open label page" })).toHaveAttribute("href", `/expressions/${labelId}`);
});

test("the right-click menu's first item opens the row's page in a new tab", async ({ page }) => {
  const { bottleId } = await idsOf("Corbett");
  await (await labelCell(page, "Corbett")).click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  const first = menu(page).getByRole("menuitem").first();
  await expect(first).toHaveText(/Open bottle page/);
  const [tab] = await Promise.all([page.context().waitForEvent("page"), first.click()]);
  await expect(tab).toHaveURL(new RegExp(`/bottles/${bottleId}$`));
});

test("a new, unsaved row has no page: no tab, a dimmed menu item and no pane link", async ({ page }) => {
  const rows = await sheet(page).locator("tbody tr").count();
  const brand = sheet(page).locator(`td[data-r="${rows - 1}"][data-c="${await col(page, "Brand")}"]`);
  await brand.click();
  await page.keyboard.type("Zzyzx Open Distilling");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: /^Open (bottle|label) page$/ })).toHaveCount(0);
  expect(await opensATab(page, () => page.keyboard.press("Alt+Enter"))).toBe(false);
  await brand.click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("menuitem").first()).toHaveAttribute("aria-disabled", "true");
});

test("a plain Enter still starts an edit, and Alt+Enter while editing opens no tab", async ({ page }) => {
  await rowOf(page, "Marlow").locator("td").nth(await col(page, "Proof")).click(); // an editable cell clear of the floating pane (a label cell on a bottle row is locked)
  await page.keyboard.press("Enter");
  const editor = sheet(page).locator("input:not([type=checkbox])").first();
  await expect(editor).toBeVisible();
  // The editor has the keys while it is open (Enter finishes the edit, whatever is held with it): no page opens.
  expect(await opensATab(page, () => page.keyboard.press("Alt+Enter"))).toBe(false);
});
