import { expect, test, type Page } from "@playwright/test";
import { MEMBER, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";

const stamp = () => Math.random().toString(36).slice(2, 8);

async function noSidewaysPageScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

// Specs create real rows; start each file from the seeded baseline.
test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the labels list shows its six fixed columns and no column picker", async ({ page }) => {
  await page.goto("/expressions");
  for (const name of [/^Label/, /Category/, /Details/, /Proof/, /MSRP/, /Own/]) {
    await expect(page.getByRole("columnheader", { name })).toBeVisible();
  }
  await expect(page.getByRole("columnheader", { name: /UPC/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Columns/ })).toHaveCount(0);
  // Old bookmarks that carry a column choice still open the list.
  await page.goto("/expressions?cols=brand,name,distilleries");
  await expect(page.getByRole("columnheader", { name: "Details" })).toBeVisible();
});

test("the bulk editor and the labels table only ever see your own collection", async ({ browser }) => {
  const brand = `Member Brand ${stamp()}`;
  const member = await browser.newPage();
  await signIn(member, MEMBER.username);
  await member.goto("/bulk-editor");
  const sheet = member.getByRole("grid", { name: "Bulk editor" });
  await expect(sheet).toBeVisible();
  await member.evaluate(() => window.localStorage.removeItem("bulk-editor:view"));
  await member.getByRole("group", { name: "What the sheet shows" }).getByRole("button", { name: "Bottles", exact: true }).click(); // labels
  const first = sheet.locator('td[data-r="0"][data-c="0"]');
  await expect(async () => {
    await first.click();
    await expect(first).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass();

  // The admin's brand is not offered; the member makes their own, deliberately, with Create.
  await member.keyboard.type("Pursuit");
  await expect(member.getByRole("listbox").getByRole("option", { name: /Pursuit Spirits/ })).toHaveCount(0);
  await member.keyboard.press("Control+A");
  await member.keyboard.type(brand);
  await member.keyboard.press("Enter");
  // Categories are shared; label names only have to be unique per account.
  await member.keyboard.type("Double Oak Spirit");
  await member.keyboard.press("Enter");
  await member.keyboard.type("Bourbon");
  await member.keyboard.press("Enter");
  // Leaving the finished row saves it: the cursor moves to the next row. (The heading is part of the sheet now, so clicking it is not leaving.)
  await sheet.locator('td[data-r="1"][data-c="0"]').click();
  await expect(member.getByRole("status")).toHaveCount(0, { timeout: 10_000 });
  await member.waitForTimeout(800);

  await member.goto("/expressions");
  await expect(member.getByText("Showing 1–1 of 1 label")).toBeVisible();
  await expect(member.locator("tbody th button", { hasText: brand })).toBeVisible();
  await expect(member.getByText(/Bardstown/)).toHaveCount(0);

  const admin = await browser.newPage();
  await signIn(admin);
  await admin.goto("/expressions");
  await expect(admin.locator("tbody th button", { hasText: "Pursuit Spirits" }).first()).toBeVisible();
  await expect(admin.getByText(brand)).toHaveCount(0);
  await admin.goto("/bulk-editor");
  await expect(admin.getByRole("grid", { name: "Bulk editor" })).toBeVisible();
  await expect(admin.getByText(brand)).toHaveCount(0);
});

test("wide grids scroll inside themselves, not the page", async ({ page }) => {
  await page.goto("/bulk-editor");
  await expect(page.getByRole("button", { name: /Fields/ })).toBeVisible();
  await noSidewaysPageScroll(page);

  await page.goto("/expressions");
  await expect(page.getByRole("columnheader", { name: "Details" })).toBeVisible();
  await noSidewaysPageScroll(page);
});

test("the old Bulk add addresses go to the bulk editor", async ({ page }) => {
  for (const url of ["/expressions/bulk", "/bottles/bulk"]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/bulk-editor$/);
    await expect(page.getByRole("grid", { name: "Bulk editor" })).toBeVisible();
  }
});

test("the tables are for looking: no inline edit, and one way to the bulk editor", async ({ page }) => {
  for (const url of ["/expressions", "/bottles"]) {
    await page.goto(url);
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Bulk add" })).toHaveCount(0);
  }
  await page.goto("/expressions");
  await page.getByRole("link", { name: "Bulk editor" }).click();
  await expect(page).toHaveURL(/\/bulk-editor$/);
});
