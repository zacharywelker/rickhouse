import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, composerPanel, seedJournal } from "./support/journal";

// Journal polish, group B: no jump when the panel is in view, the rating number and its out-of-range motion, a wheel without gaps,
// Cancel pour, and the time-of-day heading.
test.describe.configure({ mode: "serial" });

const SHOTS = ".superpowers/sdd/2026-12-07-journal-polish/shots";

test.describe("Journal polish B", () => {
  let page: Page;
  let context: BrowserContext;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.9", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.10" } });
    const response = await context.request.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, headers: { origin: baseURL ?? "" }, timeout: 120_000 });
    expect(response.ok()).toBe(true);
    page = await context.newPage();
  });

  test.afterAll(async () => { await context.close(); });

  const shot = async (name: string, target: Page | Locator = page) => {
    if (process.env.JOURNAL_SHOTS) await target.screenshot({ path: `${SHOTS}/group-b-${name}.png` });
  };
  const panel = () => composerPanel(page);
  const search = () => panel().getByRole("combobox", { name: "Search labels" });
  async function open(url = "/journal", where: Page = page) {
    await where.goto(url);
    await expect(where.getByRole("combobox", { name: "Search labels" })).toBeVisible({ timeout: 30_000 });
    await where.waitForFunction(() => {
      const el = document.querySelector("#composer-heading");
      return el !== null && Object.keys(el).some((key) => key.startsWith("__reactFiber"));
    }, undefined, { timeout: 20_000 });
  }

  // ---- item 9: time-of-day heading ---------------------------------------------------------------------------------------------------

  test("the heading follows the local time of day", async () => {
    for (const [hour, minute, title] of [[9, 0, "This morning’s pour"], [13, 0, "Today’s pour"], [18, 0, "This evening’s pour"], [22, 30, "Tonight’s pour"]] as const) {
      const timed = await context.newPage();
      try {
        await timed.clock.install({ time: new Date(2026, 11, 7, hour, minute) });
        await open("/journal", timed);
        const region = composerPanel(timed);
        await expect(region.getByRole("heading", { level: 2 })).toHaveText(title);
        await expect(region).toHaveAccessibleName(title);
        if (hour === 9 || hour === 22) await timed.screenshot({ path: `${SHOTS}/group-b-heading-${hour}.png`, clip: { x: 0, y: 60, width: 1280, height: 200 } }).catch(() => {});
      } finally {
        await timed.close();
      }
    }
  });

  test("the heading and the region name are the same text and no old wording is left on the page", async () => {
    await open();
    const heading = await panel().getByRole("heading", { level: 2 }).textContent();
    await expect(panel()).toHaveAccessibleName(heading!);
    await search().fill("review");
    await panel().getByRole("option", { name: /Review Focus 2/ }).click();
    await panel().getByRole("button", { name: "+ Nose" }).click();
    await panel().getByRole("textbox", { name: "Nose" }).fill("draft");
    await page.getByTestId("tasting-row").first().click();
    await page.getByTestId("pane").getByRole("button", { name: "Pour another" }).click();
    await expect(panel().getByRole("alertdialog")).toContainText("Your pour has an unsaved draft.");
    await expect(page.locator("body")).not.toContainText(/Tonight.s pour has/);
  });
});
