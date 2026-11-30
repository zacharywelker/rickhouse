import { expect, test } from "@playwright/test";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** The accessibility review of the Add bottle flow (data-sheet look): names, errors, focus, order. */

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.goto("/bottles/new?look=new");
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
});

test("the Label picker says it is required, once, before anything is submitted", async ({ page }) => {
  const label = page.getByRole("combobox", { name: "Label Select", exact: true });
  await expect(label).toHaveAttribute("aria-required", "true");
  await expect(label).toContainText("required");
  await expect(label).not.toHaveAttribute("aria-invalid", "true");
});

test("a failed save puts focus on the field that failed, and the field carries its own error", async ({ page }) => {
  await page.getByRole("button", { name: "Add bottle", exact: true }).click();
  const label = page.getByRole("combobox", { name: "Label Select", exact: true });
  await expect(label).toBeFocused();
  await expect(label).toHaveAttribute("aria-invalid", "true");
  const describedBy = await label.getAttribute("aria-describedby");
  await expect(page.locator(`#${describedBy}`)).toHaveText("Required.");
  // The summary names the field, and is not a second alert: the field's own error is the one announced.
  await expect(page.getByText("Not saved. Check Label.", { exact: true })).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(1);
});

test("a picker's popover has a name", async ({ page }) => {
  await page.getByRole("combobox", { name: "Label Select", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Label" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "Status", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Status" })).toBeVisible();
});

test("the Save and Cancel buttons come before the fields, where they are drawn", async ({ page }) => {
  const first = await page.evaluate(() => {
    const save = [...document.querySelectorAll("main button[type=submit]")][0]!;
    const label = document.querySelector("main [role=combobox]")!;
    return Boolean(save.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(first).toBe(true);
});

test("a row of chips is a group named by its caption", async ({ page }) => {
  await expect(page.getByRole("group", { name: "Bought", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Which one", exact: true })).toBeVisible();
});

test("a skip link is the first Tab stop and lands on the page's main content", async ({ page }) => {
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
});

test("the quick search shows where focus is, like every other control", async ({ page }) => {
  await page.getByRole("combobox", { name: "Quick search" }).focus();
  const ring = await page.evaluate(() => {
    const box = document.querySelector('[aria-label="Quick search"]')!.parentElement!;
    return getComputedStyle(box).boxShadow;
  });
  expect(ring).toContain("rgb(0, 95, 204)");
});

test("an unticked checkbox has an edge you can see (3:1)", async ({ page }) => {
  const ratio = await page.evaluate(() => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 1;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    const rgb = (c: string) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!]; };
    const lum = ([r, gr, b]: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r!) + 0.7152 * f(gr!) + 0.0722 * f(b!); };
    const box = document.querySelector("button[role=checkbox]")!;
    const cs = getComputedStyle(box);
    const a = lum(rgb(cs.borderTopColor)), b = lum(rgb(cs.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(3);
});
