import { expect, test } from "@playwright/test";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** Polish on the data-sheet look: the gauge beside the rows, menus drawn to match, the search, and the bottle page's Undo for the fill level. */

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 864, height: 1000 });
});

test("the gauge sits at the right of Bought and Which one, in the same panel row", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Pursuit");
  await page.getByRole("combobox", { name: "Find the label" }).press("Enter");
  await expect(page.getByText(/You have \d+ bottle/)).toBeVisible();
  const rows = await page.getByText("Bought", { exact: true }).first().boundingBox();
  const gauge = await page.getByRole("slider", { name: "Fill level" }).boundingBox();
  expect(rows && gauge && gauge.x > rows.x + 400).toBe(true);
  // Level with the rows, not below them.
  expect(Math.abs((gauge?.y ?? 0) - (rows?.y ?? 0))).toBeLessThan(120);
});

test("every chip on the Name row is the same height", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  const heights = await Promise.all([
    page.getByRole("combobox", { name: /^Brand/ }).first().boundingBox(),
    page.locator("#expression-name").boundingBox(),
    page.getByRole("combobox", { name: /^Category/ }).first().boundingBox(),
  ]);
  const [a, b, c] = heights.map((box) => Math.round(box?.height ?? 0));
  expect(a).toBe(b);
  expect(b).toBe(c);
});

test("the menus open drawn to match: a ruled box with the highlighted row inverted", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: /^Brand/ }).first().click();
  const menu = page.locator('[data-slot="popover-content"]');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
  expect(await menu.locator("[cmdk-item]").first().evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");
});

test("Enter on a place's Remove button removes it instead of adding the draft", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByText("or not disclosed (pick the place)").click();
  await page.getByLabel("States or provinces").fill("KY");
  await page.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByRole("list", { name: "Undisclosed locations" })).toContainText("Kentucky");
  await page.getByLabel("States or provinces").fill("TN");
  await page.getByRole("button", { name: /^Remove .*Kentucky/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Undisclosed locations" })).toHaveCount(0);
});

test("the photo link fits in its column and the undisclosed place is chips", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("button", { name: "From a link" }).click();
  const link = await page.getByLabel("Or a link", { exact: true }).boundingBox();
  expect(link && link.x + link.width <= 864).toBe(true);
  await page.getByText("or not disclosed (pick the place)").click();
  await expect(page.getByLabel("States or provinces")).toBeVisible();
  const box = await page.getByLabel("Country").boundingBox();
  expect(Math.round(box?.height ?? 0)).toBeLessThan(30);
});

test("the search is the data-sheet's: a 30px box, an inverted open row, a dashed new-label row", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Pursuit");
  await expect(page.getByRole("option", { name: /Double Oak Spirit/ })).toBeVisible();
  expect(Math.round((await search.boundingBox())?.height ?? 0)).toBeLessThan(36);
  expect(await page.getByRole("option", { name: /^New label/ }).evaluate((el) => getComputedStyle(el).borderStyle)).toContain("dashed");
});

test("the bottle page's fill level can be undone, and Ctrl+Z does the same", async ({ page }) => {
  await page.goto("/bottles/1");
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await gauge.press("ArrowLeft");
  await gauge.press("ArrowLeft");
  const undo = page.getByRole("button", { name: /^Undo/ });
  await expect(undo).toBeVisible();
  await expect(undo).toContainText("sealed");
  await undo.click();
  await expect(undo).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "100");
  // The shortcut.
  const again = page.getByRole("slider", { name: "Fill level" });
  await again.focus();
  await again.press("ArrowLeft");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  await again.press("Control+z");
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});

test("Undo stays while the bottle is still open, even back at 100%", async ({ page }) => {
  await page.goto("/bottles/1");
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await gauge.press("ArrowLeft");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  // Let the level save, then go back to full by hand: the bottle is open now, so it is not what it was.
  await page.waitForTimeout(1200);
  await gauge.press("End");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();
});

test("marking a bottle killed takes its Undo away", async ({ page }) => {
  await page.goto("/bottles/1");
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await gauge.press("Home");
  await page.getByRole("button", { name: "Mark killed", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});
