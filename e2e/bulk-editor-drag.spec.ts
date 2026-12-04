import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase, seedTournamentField } from "./support/tournament-field";

/** Dragging a column header to reorder: within its own area, snapping at the pinned boundary, linked columns as one. */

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
  await page.evaluate(() => {
    for (const key of ["bulk-editor:view", "bulk-editor:layout:both", "bulk-editor:layout:labels", "bulk-editor:layout:bottles"]) window.localStorage.removeItem(key);
  });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.reload();
  await expect(page.getByRole("grid", { name: "Bulk editor" })).toBeVisible();
});

const sheet = (page: Page) => page.getByRole("grid", { name: "Bulk editor" });
const header = (page: Page, id: string) => page.locator(`#bulk-editor-col-${id}`);
const order = (page: Page) => sheet(page).locator("thead th[data-col]").evaluateAll((cells) => cells.map((cell) => (cell as HTMLElement).dataset.col!));
const saved = (page: Page) => page.evaluate(() => JSON.parse(window.localStorage.getItem("bulk-editor:layout:both") ?? "null") as { order: string[]; pinned: string[] } | null);
const dropLine = (page: Page) => page.locator("[data-drop-line]");

async function pinThrough(page: Page, pinned: string[]) {
  await page.evaluate((pinned) => window.localStorage.setItem("bulk-editor:layout:both", JSON.stringify({ order: [], pinned })), pinned);
  await page.reload();
  await expect(sheet(page).getByRole("columnheader", { name: "Pinned", exact: true })).toBeVisible();
}
async function centre(page: Page, id: string) {
  const b = (await header(page, id).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, left: b.x, right: b.x + b.width };
}
/** Press on a header, move to x in steps, and release (unless asked to hold). */
async function drag(page: Page, id: string, toX: number, opts: { release?: boolean } = {}) {
  const from = await centre(page, id);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + toX) / 2, from.y, { steps: 6 });
  await page.mouse.move(toX, from.y, { steps: 6 });
  if (opts.release !== false) await page.mouse.up();
}

test("dragging an unpinned header left past its neighbour reorders, and a reload keeps it", async ({ page }) => {
  const before = await order(page);
  const proof = await centre(page, "proof");
  await drag(page, "abv", proof.left + 6);
  const after = await order(page);
  expect(after.indexOf("abv")).toBe(before.indexOf("proof"));
  expect(after.indexOf("proof")).toBe(before.indexOf("proof") + 1);
  await page.reload();
  await expect(sheet(page)).toBeVisible();
  await expect.poll(() => order(page)).toEqual(after);
});

test("dragging a pinned header among the pinned ones reorders the pins", async ({ page }) => {
  await pinThrough(page, ["proof", "abv"]);
  const proof = await centre(page, "proof");
  await drag(page, "abv", proof.left + 6);
  expect((await saved(page))!.pinned).toEqual(["abv", "proof"]);
  expect((await order(page)).slice(2, 4)).toEqual(["abv", "proof"]);
});

test("an unpinned header dragged onto the pinned area snaps to the first unpinned slot and is not pinned", async ({ page }) => {
  await pinThrough(page, ["proof"]);
  const proof = await centre(page, "proof");
  await drag(page, "sizeMl", proof.left + 10);
  const after = await order(page);
  expect(after.slice(0, 4)).toEqual(["brand", "name", "proof", "sizeMl"]);
  expect((await saved(page))!.pinned).toEqual(["proof"]);
});

test("a pinned header dragged far right stays last among the pinned and stays pinned", async ({ page }) => {
  await pinThrough(page, ["proof", "abv"]);
  await drag(page, "proof", 1300);
  expect((await saved(page))!.pinned).toEqual(["abv", "proof"]);
  expect((await order(page)).slice(2, 4)).toEqual(["abv", "proof"]);
});

test("a press on a header that does not move still sorts it and reorders nothing", async ({ page }) => {
  const before = await order(page);
  await header(page, "proof").getByRole("button").click();
  await expect(header(page, "proof")).toHaveAttribute("aria-sort", "ascending");
  expect(await order(page)).toEqual(before);
});

test("the age boxes move together", async ({ page }) => {
  const proof = await centre(page, "proof");
  await drag(page, "ageYears", proof.left + 6);
  const after = await order(page);
  expect(after.slice(after.indexOf("ageYears"), after.indexOf("ageYears") + 3)).toEqual(["ageYears", "ageMonths", "ageDays"]);
  expect(after.indexOf("ageYears")).toBeLessThan(after.indexOf("proof"));
});

test("Escape cancels a drag, and the next click on a header is a normal click", async ({ page }) => {
  const before = await order(page);
  const proof = await centre(page, "proof");
  await drag(page, "abv", proof.left + 6, { release: false });
  await expect(dropLine(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dropLine(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await order(page)).toEqual(before);
  await page.waitForTimeout(120);
  await header(page, "proof").getByRole("button").click();
  await expect(header(page, "proof")).toHaveAttribute("aria-sort", "ascending");
});

test("Brand and Label headers do not drag", async ({ page }) => {
  const before = await order(page);
  const label = await centre(page, "name");
  await page.mouse.move(label.x, label.y);
  await page.mouse.down();
  await page.mouse.move(label.x + 300, label.y, { steps: 8 });
  await expect(dropLine(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await order(page)).toEqual(before);
});

test("a drop line shows while dragging and is gone after the release", async ({ page }) => {
  const proof = await centre(page, "proof");
  await drag(page, "abv", proof.left + 6, { release: false });
  await expect(dropLine(page)).toBeVisible();
  await page.mouse.up();
  await expect(dropLine(page)).toHaveCount(0);
});

test("dragging to the right edge scrolls the sheet sideways", async ({ page }) => {
  const scrollLeft = () => sheet(page).evaluate((table) => (table.closest(".overflow-x-auto") as HTMLElement).scrollLeft);
  const before = await scrollLeft();
  await drag(page, "abv", 1355, { release: false });
  await expect.poll(scrollLeft).toBeGreaterThan(before);
  await page.mouse.up();
  const after = await scrollLeft();
  await page.waitForTimeout(250);
  expect(await scrollLeft()).toBe(after); // it stops when the drag ends
});

test("after Escape, releasing later over the same header does not sort it", async ({ page }) => {
  const proof = await centre(page, "proof");
  const abv = await centre(page, "abv");
  await drag(page, "proof", abv.right - 6, { release: false });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250); // longer than any grace period after a drag ends
  await page.mouse.move(proof.x, proof.y, { steps: 3 });
  await page.mouse.up(); // the press began on this header's sort button, so the release is a click on it
  await expect(header(page, "proof")).not.toHaveAttribute("aria-sort", /.+/);
});

test("another pointer's release does not end a drag", async ({ page }) => {
  const proof = await centre(page, "proof");
  await drag(page, "abv", proof.left + 6, { release: false });
  await expect(dropLine(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 99, isPrimary: false, bubbles: true })));
  await expect(dropLine(page)).toBeVisible();
  await page.mouse.up();
  await expect(dropLine(page)).toHaveCount(0);
});

/** A gesture made of synthetic pointer events, for the paths a real mouse cannot take (a browser that cancels, a window that loses focus). */
async function press(page: Page, id: string) {
  await header(page, id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, isPrimary: true, clientX: r.left + r.width / 2, clientY: r.top + 10 }));
  });
}
const moveTo = (page: Page, x: number) => page.evaluate((x) => window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, isPrimary: true, clientX: x, clientY: 200 })), x);

test("after a drag is cancelled by the browser or a lost focus, the next click on a header is not swallowed", async ({ page }) => {
  const proof = await centre(page, "proof");
  await press(page, "abv");
  await moveTo(page, proof.left + 20);
  await moveTo(page, proof.left + 6);
  await expect(dropLine(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur"))); // focus lost: no pointerup will ever come for this press
  await expect(dropLine(page)).toHaveCount(0);
  await header(page, "proof").getByRole("button").click();
  await expect(header(page, "proof")).toHaveAttribute("aria-sort", "ascending");
});

test("losing focus before the pointer has moved 5px ends the gesture: no phantom drag afterwards", async ({ page }) => {
  const before = await order(page);
  const abv = await centre(page, "abv");
  await press(page, "abv");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await moveTo(page, abv.x + 60);
  await expect(dropLine(page)).toHaveCount(0);
  expect(await order(page)).toEqual(before);
});

test("scrolled sideways, an unpinned header dragged onto the pinned area still takes the first unpinned slot", async ({ page }) => {
  await pinThrough(page, ["proof"]);
  await sheet(page).evaluate((table) => ((table.closest(".overflow-x-auto") as HTMLElement).scrollLeft = 420));
  const proof = await centre(page, "proof");
  const frozenRight = proof.right;
  // Any unpinned header that is on screen beyond the frozen area.
  const id = await sheet(page).locator("thead th[data-col]").evaluateAll((cells, edge) => {
    const found = cells.find((c) => c.getBoundingClientRect().left > edge + 20 && (c as HTMLElement).dataset.col !== "proof" && !(c as HTMLElement).dataset.col!.startsWith("age")); // not a linked unit
    return (found as HTMLElement).dataset.col!;
  }, frozenRight);
  await drag(page, id, proof.left + 10);
  expect((await order(page)).slice(0, 4)).toEqual(["brand", "name", "proof", id]);
});

test("with the Details pane open, edge-scrolling starts at the pane's edge, not the window's", async ({ page }) => {
  const scrollLeft = () => sheet(page).evaluate((table) => (table.closest(".overflow-x-auto") as HTMLElement).scrollLeft);
  const pane = await page.locator("aside[aria-label='Row details']").boundingBox();
  expect(pane, "the pane is open at this width").not.toBeNull();
  const before = await scrollLeft();
  await drag(page, "abv", pane!.x - 15, { release: false });
  await expect.poll(scrollLeft).toBeGreaterThan(before);
  await page.mouse.up();
});

test("a small nudge of a header away from the edges never scrolls the sheet", async ({ page }) => {
  const scrollLeft = () => sheet(page).evaluate((table) => (table.closest(".overflow-x-auto") as HTMLElement).scrollLeft);
  const a = await centre(page, "abv");
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 8, a.y, { steps: 3 });
  await page.waitForTimeout(250);
  expect(await scrollLeft()).toBe(0);
  await page.mouse.up();
});

test("the drop line stays inside the visible sheet, clear of the frozen columns", async ({ page }) => {
  await pinThrough(page, ["proof"]);
  await sheet(page).evaluate((table) => ((table.closest(".overflow-x-auto") as HTMLElement).scrollLeft = 420));
  const proof = await centre(page, "proof");
  const id = await sheet(page).locator("thead th[data-col]").evaluateAll((cells, edge) => {
    const found = cells.find((c) => c.getBoundingClientRect().left > edge + 20 && (c as HTMLElement).dataset.col !== "proof" && !(c as HTMLElement).dataset.col!.startsWith("age"));
    return (found as HTMLElement).dataset.col!;
  }, proof.right);
  await drag(page, id, proof.left + 10, { release: false });
  const line = await dropLine(page).boundingBox();
  expect(line).not.toBeNull();
  expect(line!.x).toBeGreaterThanOrEqual(proof.right - 2);
  await page.mouse.up();
});
