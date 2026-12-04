import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase, seedTournamentField } from "./support/tournament-field";

/** Pinned columns: held after Label while the sheet scrolls sideways, remembered per view, and only as many as fit. */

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
  // Which rows and columns exist depends on the view and the saved layout, both remembered in the browser: start clean.
  await page.evaluate(() => {
    for (const key of ["bulk-editor:view", "bulk-editor:layout:both", "bulk-editor:layout:labels", "bulk-editor:layout:bottles"]) window.localStorage.removeItem(key);
  });
  await page.reload();
  await expect(page.getByRole("grid", { name: "Bulk editor" })).toBeVisible();
});

const sheet = (page: Page) => page.getByRole("grid", { name: "Bulk editor" });
const header = (page: Page, id: string) => page.locator(`#bulk-editor-col-${id}`);
const pinnedCaption = (page: Page) => sheet(page).getByRole("columnheader", { name: "Pinned", exact: true });

async function pinThrough(page: Page, pinned: string[], view = "both") {
  await page.evaluate(({ pinned, view }) => window.localStorage.setItem(`bulk-editor:layout:${view}`, JSON.stringify({ order: [], pinned })), { pinned, view });
  await page.reload();
  await expect(sheet(page)).toBeVisible();
  await expect(pinnedCaption(page)).toBeVisible(); // the saved layout is read after the page has loaded
}
async function scrollRight(page: Page) {
  await sheet(page).evaluate((table) => {
    const box = table.closest(".overflow-x-auto") as HTMLElement;
    box.scrollLeft = box.scrollWidth;
  });
}
async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox();
  expect(b, `${selector} has no box`).not.toBeNull();
  return b!;
}
async function col(page: Page, name: string): Promise<number> {
  const names = await sheet(page).locator("thead tr:last-child th").allTextContents(); // textContent: innerText would be the uppercased text the headers are drawn in
  const index = names.findIndex((n) => n.trim() === name);
  expect(index, `no "${name}" column`).toBeGreaterThanOrEqual(0);
  return index;
}
async function active(page: Page): Promise<{ row: number; col: number } | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el?.matches("td[data-r]") ? { row: Number(el.dataset.r), col: Number(el.dataset.c) } : null;
  });
}

test("a pinned column is held right after Label while the sheet scrolls sideways, under a Pinned caption", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof"]);
  await scrollRight(page);
  const label = await box(page, "#bulk-editor-col-name");
  const proof = await box(page, "#bulk-editor-col-proof");
  expect(Math.abs(proof.x - (label.x + label.width))).toBeLessThan(1.5);
  expect(label.x).toBeLessThan(400); // Label itself is still held at the left
  const caption = await pinnedCaption(page).boundingBox();
  expect(caption).not.toBeNull();
  expect(Math.abs(caption!.x - proof.x)).toBeLessThan(1.5);
  expect(Math.abs(caption!.width - proof.width)).toBeLessThan(1.5);
});

test("a pinned column's cells line up with its header before and after scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof"]);
  const index = await col(page, "Proof");
  const cell = sheet(page).locator(`td[data-r="0"][data-c="${index}"]`);
  for (const scrolled of [false, true]) {
    if (scrolled) await scrollRight(page);
    const head = await box(page, "#bulk-editor-col-proof");
    const body = await cell.boundingBox();
    expect(body).not.toBeNull();
    const label = await box(page, "#bulk-editor-col-name");
    expect(Math.abs(head.x - (label.x + label.width))).toBeLessThan(1.5); // held, so still right after Label
    expect(Math.abs(body!.x - head.x)).toBeLessThan(1.5);
    expect(Math.abs(body!.width - head.width)).toBeLessThan(1.5);
  }
});

test("ArrowRight from Label goes to the first pinned column", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof"]);
  const label = await col(page, "Label");
  expect(await col(page, "Proof")).toBe(label + 1);
  await sheet(page).locator(`td[data-r="0"][data-c="${label}"]`).click();
  await page.keyboard.press("ArrowRight");
  expect(await active(page)).toEqual({ row: 0, col: label + 1 });
});

test("a narrow window holds only the pins that fit, and the rest are still remembered", async ({ page }) => {
  await page.setViewportSize({ width: 864, height: 900 });
  await pinThrough(page, ["proof", "abv"]);
  const proof = await box(page, "#bulk-editor-col-proof");
  const caption = await pinnedCaption(page).boundingBox();
  expect(caption).not.toBeNull();
  expect(Math.abs(caption!.width - proof.width)).toBeLessThan(1.5); // one column held, not two
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("bulk-editor:layout:both")!));
  expect(stored.pinned).toEqual(["proof", "abv"]);

  await page.setViewportSize({ width: 1366, height: 900 });
  await expect.poll(async () => (await pinnedCaption(page).boundingBox())?.width ?? 0).toBeGreaterThan(proof.width * 1.5); // both fit now
});

test("with no saved layout nothing is pinned: only Brand and Label are held", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(pinnedCaption(page)).toHaveCount(0);
  const label = await box(page, "#bulk-editor-col-name");
  await scrollRight(page);
  const after = await box(page, "#bulk-editor-col-name");
  expect(Math.abs(after.x - label.x)).toBeLessThan(1.5);
  const proof = await box(page, "#bulk-editor-col-proof");
  expect(proof.x).toBeLessThan(label.x + label.width); // scrolled out from under Label, not held after it
  expect(await header(page, "proof").count()).toBe(1);
});

/* The header's right-click menu. */

const menu = (page: Page) => page.getByRole("menu");
const menuItem = (page: Page, name: string) => menu(page).getByRole("menuitem", { name, exact: true });
async function choose(page: Page, columnId: string, item: string) {
  await header(page, columnId).click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await menuItem(page, item).click();
  await expect(menu(page)).toHaveCount(0);
}
const savedPins = (page: Page, view = "both") => page.evaluate((key) => JSON.parse(window.localStorage.getItem(`bulk-editor:layout:${key}`) ?? "null")?.pinned ?? [], view);
const headerOrder = (page: Page) => sheet(page).locator("thead th[data-col]").evaluateAll((cells) => cells.map((cell) => (cell as HTMLElement).dataset.col!));

test("Pin column from a header's menu holds it after Label, the menu then offers Unpin, and a reload keeps it", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await header(page, "proof").click({ button: "right" });
  await expect(menu(page).getByRole("menuitem").first()).toHaveText("Pin column");
  await menuItem(page, "Pin column").click();
  await expect(pinnedCaption(page)).toBeVisible();
  const label = await box(page, "#bulk-editor-col-name");
  const proof = await box(page, "#bulk-editor-col-proof");
  expect(Math.abs(proof.x - (label.x + label.width))).toBeLessThan(1.5);

  await header(page, "proof").click({ button: "right" });
  await expect(menu(page).getByRole("menuitem").first()).toHaveText("Unpin column");
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(pinnedCaption(page)).toBeVisible();
  expect(await savedPins(page)).toEqual(["proof"]);
});

test("Unpin column releases it", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof"]);
  await choose(page, "proof", "Unpin column");
  await expect(pinnedCaption(page)).toHaveCount(0);
  expect(await savedPins(page)).toEqual([]);
});

test("a pin that would take more than half the sheet is dimmed with the reason", async ({ page }) => {
  await page.setViewportSize({ width: 864, height: 900 });
  await pinThrough(page, ["proof"]);
  await header(page, "abv").click({ button: "right" });
  const pin = menuItem(page, "Pin column");
  await expect(pin).toHaveAttribute("aria-disabled", "true");
  await expect(pin).toHaveAttribute("title", "Pinned columns can use at most half the sheet");
});

test("pins belong to a view: pinned in Both, not in Labels only", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await choose(page, "proof", "Pin column");
  await expect(pinnedCaption(page)).toBeVisible();
  await page.getByRole("group", { name: "What the sheet shows" }).getByRole("button", { name: "Bottles", exact: true }).click(); // Bottles off: Labels only
  await expect(pinnedCaption(page)).toHaveCount(0);
  expect(await savedPins(page, "labels")).toEqual([]);
  await page.getByRole("group", { name: "What the sheet shows" }).getByRole("button", { name: "Bottles", exact: true }).click(); // and back to both
  await expect(pinnedCaption(page)).toBeVisible();
});

test("a pinned column hidden in Fields comes back still pinned", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof"]);
  await page.getByRole("button", { name: /^Fields/ }).click();
  await page.getByLabel("Proof", { exact: true }).uncheck();
  await page.keyboard.press("Escape");
  await expect(header(page, "proof")).toHaveCount(0);
  await expect(pinnedCaption(page)).toHaveCount(0);
  await page.getByRole("button", { name: /^Fields/ }).click();
  const proofBox = page.getByLabel("Proof", { exact: true });
  await proofBox.focus();
  await page.keyboard.press("Space");
  await expect(proofBox).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(pinnedCaption(page)).toBeVisible();
  expect(await savedPins(page)).toEqual(["proof"]);
});

test("Unpin all columns and Reset column order", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof", "abv"]);
  await choose(page, "abv", "Unpin all columns");
  await expect(pinnedCaption(page)).toHaveCount(0);

  const before = await headerOrder(page);
  await choose(page, "abv", "Move left");
  const moved = await headerOrder(page);
  expect(moved).not.toEqual(before);
  expect(moved.indexOf("abv")).toBe(before.indexOf("abv") - 1);
  await choose(page, "abv", "Reset column order");
  expect(await headerOrder(page)).toEqual(before);
});

test("Alt+F10 on a cell opens the menu for its column", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const index = await col(page, "Proof");
  await sheet(page).locator(`td[data-r="0"][data-c="${index}"]`).click();
  await page.keyboard.press("Alt+F10");
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("menuitem").first()).toHaveText("Pin column");
  await page.keyboard.press("Enter");
  await expect(pinnedCaption(page)).toBeVisible();
});

test("Brand and Label have no column menu", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await header(page, "brand").click({ button: "right", position: { x: 80, y: 8 } });
  await expect(menu(page)).toHaveCount(0);
  await header(page, "name").click({ button: "right" });
  await expect(menu(page)).toHaveCount(0);
});

test("pinning a column leaves the cursor on the same column, not the same position", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const abv = (await headerOrder(page)).indexOf("abv");
  await sheet(page).locator(`td[data-r="0"][data-c="${abv}"]`).click();
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Enter"); // Pin column
  await expect(pinnedCaption(page)).toBeVisible();
  const now = (await headerOrder(page)).indexOf("abv");
  expect(now).toBeLessThan(abv);
  expect(await active(page)).toEqual({ row: 0, col: now });
});

test("a selected range is still tinted on a pinned cell", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof"]);
  const index = await col(page, "Proof");
  const cell = sheet(page).locator(`td[data-r="0"][data-c="${index}"]`);
  const plain = await cell.evaluate((el) => getComputedStyle(el).backgroundColor);
  await cell.click();
  await page.keyboard.press("Shift+ArrowDown");
  const tinted = await sheet(page).locator(`td[data-r="0"][data-c="${index}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(tinted).not.toBe(plain); // the held cell's own background does not hide the selection (a review worried it would; it does not)
});

test("a window that shrinks and releases a pin leaves the cursor on the same column", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["proof", "abv"]);
  const index = (await headerOrder(page)).indexOf("abv");
  await sheet(page).locator(`td[data-r="0"][data-c="${index}"]`).click();
  await page.setViewportSize({ width: 864, height: 900 }); // only one pin fits now: ABV goes back to its own place
  await expect.poll(async () => (await pinnedCaption(page).boundingBox())?.width ?? 0).toBeLessThan(200);
  const now = (await headerOrder(page)).indexOf("abv");
  expect(now).toBeGreaterThan(index);
  await expect(sheet(page).locator(`td[tabindex="0"]`)).toHaveAttribute("data-c", String(now));
});

test("the Age caption carries the pinned area's right edge when the age boxes are the last pin", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await pinThrough(page, ["ageYears"]);
  const band = sheet(page).getByRole("columnheader", { name: "Age", exact: true });
  await expect(band).toBeVisible();
  expect(await band.evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(/\) 1px 0px 0px 0px/);
});
