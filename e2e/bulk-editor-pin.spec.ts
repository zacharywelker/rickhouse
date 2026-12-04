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
