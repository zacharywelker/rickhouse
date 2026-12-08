import { expect, test } from "@playwright/test";
import { MEMBER, PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, seedJournal } from "./support/journal";

test.describe("Journal history", () => {
  test.beforeAll(async ({ playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    // `next dev` compiles a route on first use and reloads open pages while it does, which aborts navigations on a tight host.
    // Visit the routes once without a browser so the tests see them compiled. Harmless against a built app.
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.1", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal", "/journal?page=2"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
  });

  // One sign-in for the four checks on the seeded account: every page load and sign-in is costly on the shared host.
  test("shows the history: headline, month groups, rows, paging, last page and 864px width", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
    await expect(page.getByTestId("headline")).toContainText(/\S/);
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    await expect(page.getByText("35 tastings")).toBeVisible();

    const rows = page.getByTestId("tasting-row");
    await expect(rows).toHaveCount(30);
    expect(await page.getByTestId("month-heading").count()).toBeGreaterThanOrEqual(5);
    const first = rows.first();
    await expect(first.getByTestId("row-label")).toHaveText("Copper Lantern Review Focus 1");
    await expect(first.getByTestId("row-variant")).not.toHaveText("");
    await expect(first.getByTestId("row-date")).toContainText(/[A-Z][a-z]{2} \d{1,2}/);
    await expect(first.getByTestId("row-thumb")).toBeVisible();
    // The newest pour is unrated; the second one carries a rating bar.
    await expect(first.getByTestId("rating-bar")).toHaveCount(0);
    await expect(rows.nth(1).getByTestId("rating-bar")).toBeVisible();
    // The first row is selected by default and the pane names it.
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("pane")).toContainText("Review Focus 1");

    // Per-page select and numbered pages change the URL and survive reload.
    await page.getByLabel("Per page").selectOption("10");
    await expect(page).toHaveURL(/size=10/);
    await expect(page.getByTestId("tasting-row")).toHaveCount(10);
    await page.getByRole("link", { name: "Page 2" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole("link", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await page.reload();
    await expect(page).toHaveURL(/size=10.*page=2|page=2.*size=10/);
    await expect(page.getByTestId("tasting-row")).toHaveCount(10);
    await expect(page.getByLabel("Per page")).toHaveValue("10");

    // page=99 shows the last page, and selecting a row sets sel.
    await page.goto("/journal?page=99");
    await expect(page.getByTestId("tasting-row")).toHaveCount(5);
    await expect(page.getByTestId("tasting-row").last().getByTestId("row-label")).toHaveText("Copper Lantern Review Focus 2");
    await expect(page.getByRole("link", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await page.getByTestId("tasting-row").nth(2).click();
    await expect(page).toHaveURL(/sel=\d+/);
    await expect(page.getByTestId("tasting-row").nth(2)).toHaveAttribute("aria-current", "true");

    // A filter with no matches says so, and the headline still describes the whole journal.
    await page.goto("/journal?q=zzzzzz");
    await expect(page.getByTestId("history-empty")).toContainText("No tastings match.");
    await expect(page.getByTestId("headline")).toContainText(/this week|so far/);

    // No horizontal scroll at 375px (stacked) or 864px.
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/journal");
    await expect(page.getByTestId("tasting-row").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 864, height: 900 });
    await page.goto("/journal");
    await expect(page.getByTestId("tasting-row").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("next and previous page links leave a selected tasting behind and stay on the page they name", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    await page.getByTestId("tasting-row").nth(2).click();
    await expect(page).toHaveURL(/sel=\d+/);
    await page.getByRole("link", { name: "Next page" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page).not.toHaveURL(/sel=/);
    await page.waitForTimeout(2000); // it must not bounce back to the page of the old selection
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole("link", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("tasting-row").first()).toHaveAttribute("aria-current", "true");
    await page.getByRole("link", { name: "Previous page" }).click();
    await expect(page).not.toHaveURL(/page=2/);
    await expect(page.getByRole("link", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
  });

  test("an account with no tastings gets one line pointing at the writing area", async ({ page }) => {
    await signIn(page, MEMBER.username);
    await page.goto("/journal");
    await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
    await expect(page.getByTestId("tasting-row")).toHaveCount(0);
    await expect(page.getByTestId("history-empty")).toContainText("Write your first one above.");
  });
});
