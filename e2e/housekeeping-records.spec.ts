import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { bottleByNote, labelByName, leftBlankCount, seedRecordsField, setLabelMsrp, storeIdByName } from "./support/housekeeping-records";
import { assertThrowawayDatabase } from "./support/tournament-field";

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  await seedRecordsField();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

// Every row of a pill on one page, whatever the example data adds.
const ALL = "mp=48";
const section = (page: Page) => page.getByRole("region", { name: "Missing details" });
const row = (page: Page, label: string, what: RegExp) => section(page).getByRole("group", { name: new RegExp(`^${label}: ${what.source}`) });
const notice = (page: Page, text: string | RegExp) => section(page).getByRole("status").filter({ hasText: text });
const pill = (page: Page, name: RegExp) => section(page).getByRole("navigation", { name: "What is missing" }).getByRole("link", { name });
const tab = (page: Page, name: RegExp) => section(page).getByRole("navigation", { name: "Kinds of record with missing details" }).getByRole("link", { name });

test("the Labels tab has an MSRP, Proof and Age pill, and lists only what each is missing", async ({ page }) => {
  await page.goto(`/housekeeping?mt=labels&${ALL}`);
  await expect(tab(page, /^Labels/)).toHaveAttribute("aria-current", "page");
  await expect(pill(page, /^MSRP/)).toHaveAttribute("aria-current", "page");
  await expect(row(page, "Mm Home Mm Msrp 01", /no MSRP/)).toBeVisible();
  await expect(row(page, "Mm Home Mm Proof 1", /no MSRP/)).toHaveCount(0);
  // Its vintages all carry an MSRP, so the label's own blank is not a gap.
  await expect(row(page, "Mm Home Mm Covered", /no MSRP/)).toHaveCount(0);

  await page.goto(`/housekeeping?mt=labels&mf=proof&${ALL}`);
  await expect(row(page, "Mm Home Mm Proof 1", /no proof/)).toBeVisible();
  await expect(row(page, "Mm Home Mm Msrp 01", /no proof/)).toHaveCount(0);

  await page.goto(`/housekeeping?mt=labels&mf=age&${ALL}`);
  await expect(row(page, "Mm Home Mm Age 1", /no age/)).toBeVisible();
  await expect(row(page, "Mm Home Mm Blanco", /no age/)).toBeVisible();
  // A vodka takes no age, and the others have one.
  await expect(row(page, "Mm Home Mm Vodka", /no age/)).toHaveCount(0);
  await expect(row(page, "Mm Home Mm Msrp 01", /no age/)).toHaveCount(0);
});

test("Enter in the MSRP box saves it, leaves a notice, and focus lands on the next row; nothing else on the label moves", async ({ page }) => {
  await page.goto(`/housekeeping?mt=labels&${ALL}`);
  await page.getByLabel("MSRP for Mm Home Mm Msrp 01").fill("55");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Msrp 01”/)).toBeVisible();
  await expect(page.getByLabel("MSRP for Mm Home Mm Msrp 02")).toBeFocused();
  await expect(row(page, "Mm Home Mm Msrp 01", /no MSRP/)).toHaveCount(0);
  const saved = await labelByName("Mm Msrp 01");
  expect(Number(saved!.msrp)).toBe(55);
  expect(Number(saved!.proof)).toBe(90);
  expect(Number(saved!.age_years)).toBe(4);
});

test("the proof box shows the ABV as you type and saves the proof", async ({ page }) => {
  await page.goto(`/housekeeping?mt=labels&mf=proof&${ALL}`);
  const target = row(page, "Mm Home Mm Proof 1", /no proof/);
  await target.getByLabel("Proof for Mm Home Mm Proof 1").fill("101");
  await expect(target).toContainText("50.5% ABV");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Proof 1”/)).toBeVisible();
  expect(Number((await labelByName("Mm Proof 1"))!.proof)).toBe(101);
});

test("an age is years, or months where the form has no years box, or It's NAS", async ({ page }) => {
  await page.goto(`/housekeeping?mt=labels&mf=age&${ALL}`);
  await page.getByLabel("Age in years for Mm Home Mm Age 1").fill("6");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Age 1”/)).toBeVisible();
  expect(Number((await labelByName("Mm Age 1"))!.age_years)).toBe(6);

  await row(page, "Mm Home Mm Age 2", /no age/).getByRole("button", { name: "It’s NAS" }).click();
  await expect(notice(page, /Saved “Mm Home Mm Age 2”/)).toBeVisible();
  expect(await labelByName("Mm Age 2")).toMatchObject({ is_nas: true });

  // A blanco is under a year by law: the form has months, not years, so the row has only months and no NAS button.
  const blanco = row(page, "Mm Home Mm Blanco", /no age/);
  await expect(blanco.getByLabel("Age in years for Mm Home Mm Blanco")).toHaveCount(0);
  await expect(blanco.getByRole("button", { name: "It’s NAS" })).toHaveCount(0);
  await blanco.getByLabel("Age in months for Mm Home Mm Blanco").fill("6");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Blanco”/)).toBeVisible();
  expect(await labelByName("Mm Blanco")).toMatchObject({ age_months: 6 });
});

test("Leave blank on a label persists, and a page that is out of date cannot write over a value entered since", async ({ page }) => {
  await page.goto(`/housekeeping?mt=labels&${ALL}`);
  await row(page, "Mm Home Mm Msrp 03", /no MSRP/).getByRole("button", { name: "Leave blank" }).click();
  await expect(notice(page, /Left “Mm Home Mm Msrp 03” as it is/)).toBeVisible();
  await page.reload();
  await expect(row(page, "Mm Home Mm Msrp 03", /no MSRP/)).toHaveCount(0);
  expect(await leftBlankCount("labels", "msrp")).toBe(1);

  await setLabelMsrp("Mm Msrp 04", 30); // as the bulk editor or another tab might
  const stale = row(page, "Mm Home Mm Msrp 04", /no MSRP/);
  await stale.getByLabel("MSRP for Mm Home Mm Msrp 04").fill("99");
  await page.keyboard.press("Enter");
  await expect(stale.getByRole("alert")).toContainText("filled in since this page loaded");
  expect(Number((await labelByName("Mm Msrp 04"))!.msrp)).toBe(30);
});

test("a bad value says so, keeps the row, and saves nothing", async ({ page }) => {
  await page.goto(`/housekeeping?mt=labels&${ALL}`);
  const target = row(page, "Mm Home Mm Msrp 05", /no MSRP/);
  await target.getByRole("button", { name: "Save" }).click();
  await expect(target.getByRole("alert")).toContainText("Enter the MSRP");
  await target.getByLabel("MSRP for Mm Home Mm Msrp 05").fill("not money");
  await target.getByRole("button", { name: "Save" }).click();
  await expect(target.getByRole("alert")).toBeVisible();
  await expect(target).toBeVisible();
  expect((await labelByName("Mm Msrp 05"))!.msrp).toBeNull();
});

test("the Bottles tab asks a bought bottle for a price and a store, never a gift, a trade or a wishlist bottle", async ({ page }) => {
  await page.goto(`/housekeeping?mt=bottles&${ALL}`);
  await expect(tab(page, /^Bottles/)).toHaveAttribute("aria-current", "page");
  await expect(pill(page, /^Price paid/)).toHaveAttribute("aria-current", "page");
  await expect(section(page).getByRole("group", { name: /no price paid$/ }).filter({ hasText: "purchase" }).first()).toBeVisible();
  const price = await section(page).getByRole("group", { name: /no price paid$/ }).count();
  expect(price).toBeGreaterThanOrEqual(2);
  // The gift and the wishlist bottle are not among them; both are checked in the database below.
  expect(await bottleByNote("mm-gift")).toMatchObject({ acquisition: "gift", price_paid: null });
  expect(await bottleByNote("mm-wish")).toMatchObject({ status: "wishlist" });
});

test("Enter saves a price, and It was a gift sets the acquisition and asks no more", async ({ page }) => {
  await page.goto(`/housekeeping?mt=bottles&${ALL}`);
  const first = section(page).getByRole("group", { name: /no price paid$/ }).first();
  await first.getByRole("textbox").fill("62.50");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Bottled”/)).toBeVisible();
  expect(Number((await bottleByNote("mm-price-1"))!.price_paid)).toBe(62.5);

  const second = section(page).getByRole("group", { name: /no price paid$/ }).filter({ has: page.getByRole("button", { name: "It was a gift" }) }).first();
  await second.getByRole("button", { name: "It was a gift" }).click();
  // The first save's notice is still listed above, so wait for the second.
  await expect(section(page).getByText(/Saved “Mm Home Mm Bottled”/)).toHaveCount(2);
  expect(await bottleByNote("mm-price-2")).toMatchObject({ acquisition: "gift", price_paid: null });
});

test("the Store pill picks from your stores and Enter saves; the Date pill takes a date", async ({ page }) => {
  await page.goto(`/housekeeping?mt=bottles&mf=store&${ALL}`);
  const target = section(page).getByRole("group", { name: /no store$/ }).first();
  const picker = target.getByRole("combobox");
  expect(await picker.locator("option").allInnerTexts()).toEqual(expect.arrayContaining(["Choose a store", "Mm Shop A", "Mm Shop B"]));
  await picker.focus();
  await picker.selectOption({ label: "Mm Shop B" });
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Bottled”/)).toBeVisible();
  expect(await bottleByNote("mm-store-1")).toMatchObject({ store_id: await storeIdByName("Mm Shop B") });

  await page.goto(`/housekeeping?mt=bottles&mf=date&${ALL}`);
  const dated = section(page).getByRole("group", { name: /no date acquired$/ }).first();
  await dated.getByLabel(/Date acquired for/).fill("2024-05-01");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Mm Home Mm Bottled”/)).toBeVisible();
  expect((await bottleByNote("mm-date-1"))!.date_acquired_text).toBe("2024-05-01");
});

test("each section keeps its place when the Missing details tab changes", async ({ page }) => {
  await page.goto("/housekeeping?tab=vintages&dup=stores&mp=8");
  await tab(page, /^Labels/).click();
  await expect(page).toHaveURL(/mt=labels/);
  await expect(page).toHaveURL(/tab=vintages/);
  await expect(page).toHaveURL(/dup=stores/);
  await pill(page, /^Age/).click();
  await expect(page).toHaveURL(/mf=age/);
  await expect(page).toHaveURL(/mt=labels/);
});

test("switching a pill, a tab or the page size keeps you where you were on the page", async ({ page }) => {
  // The Housekeeping page is long and Missing details is its last section: a navigation that scrolls to the top throws you far from your work.
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto("/housekeeping?mt=labels&mp=8");
  const heading = section(page).getByRole("heading", { name: "Missing details" });
  await heading.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 160));
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  const before = await scrollY();
  expect(before).toBeGreaterThan(500);

  await pill(page, /^Proof/).click();
  await expect(page).toHaveURL(/mf=proof/);
  await page.waitForTimeout(600);
  expect(await scrollY()).toBeGreaterThan(before - 600);

  await section(page).getByLabel("Missing details per page").selectOption("12");
  await expect(page).toHaveURL(/mp=12/);
  await page.waitForTimeout(600);
  expect(await scrollY()).toBeGreaterThan(before - 600);

  await tab(page, /^Bottles/).click();
  await expect(page).toHaveURL(/mt=bottles/);
  await page.waitForTimeout(600);
  expect(await scrollY()).toBeGreaterThan(before - 600);
});

