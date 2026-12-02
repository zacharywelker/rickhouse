import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { distilleryLinks, leftBlankLinks, mashbillCount, seedLinksField } from "./support/housekeeping-links";
import { assertThrowawayDatabase } from "./support/tournament-field";

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  await seedLinksField();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

// Every row of a pill on one page, whatever the example data adds.
const ALL = "mp=48";
const DIST = `/housekeeping?mt=labels&mf=distillery&${ALL}`;
const MASH = `/housekeeping?mt=labels&mf=mashbill&${ALL}`;
const section = (page: Page) => page.getByRole("region", { name: "Missing details" });
const row = (page: Page, name: string, what: "distillery" | "mashbill") => section(page).getByRole("group", { name: `${name}: no ${what}` });
const notice = (page: Page, text: string | RegExp) => section(page).getByRole("status").filter({ hasText: text });

test("a label is suggested the distillery its brand's other labels share, and told how many agree", async ({ page }) => {
  await page.goto(DIST);
  const target = row(page, "Ml Wild Target", "distillery");
  await expect(target).toContainText("4 of 4 other Ml Wild labels use Ml Dist A");
  await expect(target.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(target.getByRole("button", { name: "Choose another" })).toBeVisible();
});

test("no suggestion where the siblings disagree, where too few have one, or where only another category's labels do", async ({ page }) => {
  await page.goto(DIST);
  const split = row(page, "Ml Split Target", "distillery");
  await expect(split).toContainText("The other Ml Split labels use 2 different distilleries");
  await expect(split.getByRole("button", { name: "Accept" })).toHaveCount(0);
  const few = row(page, "Ml Few Target", "distillery");
  await expect(few).toContainText("Only 2 other Ml Few labels have one");
  await expect(few.getByRole("button", { name: "Accept" })).toHaveCount(0);
  // Three bourbons share a distillery, but the brand's one rye has no ryes beside it.
  const mixed = row(page, "Ml Mixed Target", "distillery");
  await expect(mixed).toContainText("No other Ml Mixed labels have one");
  await expect(mixed.getByRole("button", { name: "Accept" })).toHaveCount(0);
});

test("a non-distiller producer is not asked for a distillery, and a placeholder label for neither", async ({ page }) => {
  await page.goto(DIST);
  await expect(row(page, "Ml Sourced Target", "distillery")).toHaveCount(0);
  await expect(row(page, "Ml Quiet Hidden", "distillery")).toHaveCount(0);
  await page.goto(MASH);
  await expect(row(page, "Ml Quiet Hidden", "mashbill")).toHaveCount(0);
  // The sourced brand's label still has no mashbill, and nothing suggests one.
  await expect(row(page, "Ml Sourced Target", "mashbill")).toBeVisible();
});

test("Accept links the suggested distillery as an inferred link, leaves a notice, and the row goes", async ({ page }) => {
  await page.goto(DIST);
  await row(page, "Ml Wild Target", "distillery").getByRole("button", { name: "Accept" }).click();
  await expect(notice(page, /Saved “Ml Wild Target”/)).toBeVisible();
  await expect(row(page, "Ml Wild Target", "distillery")).toHaveCount(0);
  expect(await distilleryLinks("Ml Wild", "Target")).toEqual([{ name: "Ml Dist A", inferred: true }]);
});

test("accepting the mashbill suggestion keeps the distillery the label already has", async ({ page }) => {
  // This label has its distillery already (not inferred) and no mashbill: the three lists are saved together, so linking the mashbill must not drop it.
  expect(await distilleryLinks("Ml Pair", "Target Linked")).toEqual([{ name: "Ml Dist A", inferred: false }]);
  await page.goto(MASH);
  const target = row(page, "Ml Pair Target Linked", "mashbill");
  await expect(target).toContainText("4 of 4 other Ml Pair labels use 75% Corn");
  await target.getByRole("button", { name: "Accept" }).click();
  await expect(notice(page, /Saved “Ml Pair Target Linked”/)).toBeVisible();
  expect(await mashbillCount("Ml Pair", "Target Linked")).toBe(1);
  expect(await distilleryLinks("Ml Pair", "Target Linked")).toEqual([{ name: "Ml Dist A", inferred: false }]);
});

test("Choose another opens the label form's own distillery picker", async ({ page }) => {
  await page.goto(DIST);
  const target = row(page, "Ml Split Target", "distillery");
  await target.getByRole("button", { name: "Choose another" }).click();
  await expect(target.getByText(/Every distillery that contributed/)).toBeVisible();
  await expect(target.getByRole("button", { name: "Choose another" })).toHaveAttribute("aria-expanded", "true");
  // Nothing is saved until Save, and Save waits for a choice.
  await expect(target.getByRole("button", { name: "Save distillery" })).toBeDisabled();
  expect(await distilleryLinks("Ml Split", "Target")).toEqual([]);
});

test("only one Choose another panel is open at a time", async ({ page }) => {
  await page.goto(DIST);
  const first = row(page, "Ml Split Target", "distillery");
  const second = row(page, "Ml Few Target", "distillery");
  await first.getByRole("button", { name: "Choose another" }).click();
  await expect(first.getByRole("button", { name: "Choose another" })).toHaveAttribute("aria-expanded", "true");
  await second.getByRole("button", { name: "Choose another" }).click();
  await expect(second.getByRole("button", { name: "Choose another" })).toHaveAttribute("aria-expanded", "true");
  // Two pickers would share control ids; the first closes when the second opens.
  await expect(first.getByRole("button", { name: "Choose another" })).toHaveAttribute("aria-expanded", "false");
  await expect(section(page).getByText(/Every distillery that contributed/)).toHaveCount(1);
});

test("Leave blank is gone after a reload, for that pill only", async ({ page }) => {
  await page.goto(DIST);
  await row(page, "Ml Few Target", "distillery").getByRole("button", { name: "Leave blank" }).click();
  await expect(notice(page, /Left “Ml Few Target” as it is/)).toBeVisible();
  await page.reload();
  await expect(row(page, "Ml Few Target", "distillery")).toHaveCount(0);
  expect(await leftBlankLinks("distillery")).toBe(1);
  await page.goto(MASH);
  await expect(row(page, "Ml Few Target", "mashbill")).toBeVisible();
});

test("the Labels tab has Mashbill and Distillery pills, and keeps the other sections' places", async ({ page }) => {
  await page.goto("/housekeeping?tab=vintages&dup=stores&mt=labels");
  const pills = section(page).getByRole("navigation", { name: "What is missing" });
  await expect(pills.getByRole("link", { name: /^Mashbill/ })).toBeVisible();
  await pills.getByRole("link", { name: /^Distillery/ }).click();
  await expect(page).toHaveURL(/mf=distillery/);
  await expect(page).toHaveURL(/tab=vintages/);
  await expect(page).toHaveURL(/dup=stores/);
});
