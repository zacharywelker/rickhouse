import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, journalSql, seedJournal } from "./support/journal";

const controls = (page: Page) => page.getByRole("search", { name: "Filter tastings" });
const search = (page: Page) => page.getByLabel("Search tastings");
const rows = (page: Page) => page.getByTestId("tasting-row");
const count = (page: Page, n: number) => page.getByText(`${n} ${n === 1 ? "tasting" : "tastings"}`, { exact: true });

test.describe("Journal search, sort and filters", () => {
  let rumName = "";
  let rated8 = 0;

  test.beforeAll(async ({ playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    // Give a few seeded tastings words of their own (no row is added, so counts stay as the seed made them).
    await journalSql(async (sql) => {
      await sql`UPDATE tasting_notes SET nose = 'Zebrawood marmalade' WHERE nose = 'Nose 4'`;
      await sql`UPDATE tasting_notes SET palate = 'Quincewine' WHERE palate = 'Palate 9'`;
      await sql`UPDATE tasting_notes SET overall = ${"100% pure_proof it's"} WHERE overall = 'Overall 14'`;
      await sql`UPDATE tasting_notes SET tasted_at = 'Harbor Tavern' WHERE finish = 'Finish 19'`;
      const [rum] = await sql<{ name: string }[]>`SELECT c.name FROM expressions e JOIN categories c ON c.id = e.category_id WHERE e.name = 'Review Island'`;
      rumName = rum!.name;
      const [n] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM tasting_notes WHERE rating >= 8`;
      rated8 = n!.n;
    });
    // Compile the routes once without a browser so the tests see them ready (see journal-history.spec.ts).
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.2", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal", "/journal?page=2", "/journal?q=zebrawood"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
  });

  test("typing filters the list, resets to page 1, matches punctuation literally and offers Clear filters", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal?page=2");
    await expect(rows(page)).toHaveCount(5);

    // Words from the notes, a place and a flavor all find their tastings; the URL follows and page goes back to 1.
    await search(page).fill("  zebrawood ");
    await expect(page).toHaveURL(/[?&]q=zebrawood(&|$)/);
    await expect(page).not.toHaveURL(/page=/);
    await expect(rows(page)).toHaveCount(1);
    await expect(count(page, 1)).toBeVisible();
    await search(page).fill("harbor");
    await expect(rows(page)).toHaveCount(1);
    await search(page).fill("caramel");
    await expect(rows(page)).toHaveCount(7);
    await search(page).fill("quince");
    await expect(rows(page)).toHaveCount(1);

    // %, _ and a quote are literal text, not wildcards. Each one first meets a query that must match nothing, so a stale list cannot pass,
    // then must land on the one tasting whose overall note is "100% pure_proof it's".
    for (const q of ["%", "_", "'"]) {
      await search(page).fill(`${q}z`);
      await expect(page.getByTestId("history-empty")).toContainText("No tastings match.");
      await search(page).fill(q);
      await expect(page).toHaveURL(new RegExp(`[?&]${new URLSearchParams({ q }).toString()}(&|$)`));
      await expect(rows(page)).toHaveCount(1);
      await expect(page.getByTestId("pane")).toContainText("pure_proof");
    }

    // A 150-character query in the URL reaches the server: no error, no match, and the box shows the 100 characters the page keeps.
    const long = await page.goto("/journal?q=" + "z".repeat(150));
    expect(long?.status()).toBe(200);
    await expect(page.getByTestId("history-empty")).toContainText("No tastings match.");
    await expect(search(page)).toHaveValue("z".repeat(100));

    // The empty state offers a link that brings the list back.
    await search(page).fill("qqqqqq");
    await expect(page.getByTestId("history-empty")).toContainText("No tastings match.");
    await expect(page.getByTestId("headline")).toContainText(/this week|so far/);
    await expect(controls(page)).toBeVisible();
    await page.getByTestId("history-empty").getByRole("link", { name: "Clear filters" }).click();
    await expect(rows(page)).toHaveCount(30);
    await expect(search(page)).toHaveValue("");
    await expect(page).not.toHaveURL(/q=/);

    // Escape clears the box; reload keeps what the URL says.
    await search(page).fill("zebrawood");
    await expect(rows(page)).toHaveCount(1);
    await page.reload();
    await expect(search(page)).toHaveValue("zebrawood");
    await expect(rows(page)).toHaveCount(1);
    await search(page).press("Escape");
    await expect(search(page)).toHaveValue("");
    await expect(rows(page)).toHaveCount(30);
    await expect(page).not.toHaveURL(/q=/);
  });

  test("sort, category and rating selects, per page, and Back", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    const bar = controls(page);
    await expect(bar.getByRole("button", { name: "Clear filters" })).toHaveCount(0);

    await bar.getByLabel("Sort").selectOption("high");
    await expect(page).toHaveURL(/sort=high/);
    await expect(rows(page).first().getByTestId("rating-bar")).toContainText("9.5");
    await bar.getByLabel("Sort").selectOption("low");
    await expect(page).toHaveURL(/sort=low/);
    await expect(rows(page).first().getByTestId("rating-bar")).toContainText("5.0");
    await bar.getByLabel("Sort").selectOption("new");
    await expect(page).not.toHaveURL(/sort=/);
    await expect(page.getByTestId("month-heading").first()).toBeVisible();

    await bar.getByLabel("Category").selectOption(rumName);
    await expect(page).toHaveURL(/category=/);
    await expect(count(page, 11)).toBeVisible();
    await expect(bar.getByRole("button", { name: "Clear filters" })).toBeVisible();
    await bar.getByLabel("Category").selectOption("");
    await expect(count(page, 35)).toBeVisible();

    await bar.getByLabel("Rating").selectOption("8");
    await expect(page).toHaveURL(/minRating=8/);
    await expect(count(page, rated8)).toBeVisible();
    await bar.getByLabel("Per page").selectOption("10");
    await expect(page).toHaveURL(/size=10/);
    await expect(rows(page)).toHaveCount(Math.min(10, rated8));

    // Back walks through the explicit changes; the controls follow the URL.
    await page.goBack();
    await expect(page).not.toHaveURL(/size=/);
    await expect(bar.getByLabel("Rating")).toHaveValue("8");
    await page.goBack();
    await expect(page).not.toHaveURL(/minRating/);
    await expect(bar.getByLabel("Rating")).toHaveValue("0");
    await page.reload();
    await expect(bar.getByLabel("Rating")).toHaveValue("0");

    // Clear filters keeps the per-page size and the sort.
    await page.goto("/journal?size=10&sort=high&q=review&minRating=7&category=" + encodeURIComponent(rumName) + "&page=1");
    await expect(search(page)).toHaveValue("review");
    await bar.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/size=10/);
    await expect(page).toHaveURL(/sort=high/);
    await expect(page).not.toHaveURL(/q=|minRating|category=/);
    await expect(search(page)).toHaveValue("");
    await expect(bar.getByLabel("Rating")).toHaveValue("0");
    await expect(count(page, 35)).toBeVisible();
  });

  test("a flavor capsule in a row filters to it, shows a removable chip, and Back restores the list", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    const first = rows(page).first();
    await expect(first.getByRole("button", { name: "caramel" })).toBeVisible();
    await first.getByRole("button", { name: "caramel" }).click();
    await expect(page).toHaveURL(/flavor=caramel/);
    await expect(count(page, 7)).toBeVisible();
    await expect(controls(page).getByRole("button", { name: "Remove filter: caramel" })).toBeVisible();
    await expect(controls(page).getByRole("button", { name: "Clear filters" })).toBeVisible();
    await page.reload();
    await expect(controls(page).getByRole("button", { name: "Remove filter: caramel" })).toBeVisible();
    await expect(rows(page)).toHaveCount(7);

    await controls(page).getByRole("button", { name: "Remove filter: caramel" }).click();
    await expect(page).not.toHaveURL(/flavor=/);
    await expect(count(page, 35)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/flavor=caramel/);
    await expect(rows(page)).toHaveCount(7);

    // Clear filters removes the flavor and anything else at once.
    await search(page).fill("review");
    await expect(page).toHaveURL(/q=review/);
    await controls(page).getByRole("button", { name: "Clear filters" }).click();
    await expect(page).not.toHaveURL(/flavor=|q=/);
    await expect(count(page, 35)).toBeVisible();
    await expect(controls(page).getByRole("button", { name: /Remove filter/ })).toHaveCount(0);
  });

  test("an older navigation arriving late does not revert newer typing", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    // The navigation for q=a is slow and q=ab slower: q=a commits after "ab" was typed and sent, and must not put "a" back in the box.
    await page.route(/[?&]q=a(&|$)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    await page.route(/[?&]q=ab(&|$)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await route.continue();
    });
    await search(page).pressSequentially("a");
    await page.waitForTimeout(400);
    await search(page).pressSequentially("b");
    await expect(search(page)).toHaveValue("ab");
    await page.waitForTimeout(400);
    await expect(search(page)).toHaveValue("ab");
    await expect(page).toHaveURL(/[?&]q=ab(&|$)/);
    await page.waitForTimeout(500);
    await expect(search(page)).toHaveValue("ab");
  });

  test("a select changed right after typing keeps the typed text, and typing keeps the select", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    await search(page).fill("zebra");
    await controls(page).getByLabel("Sort").selectOption("high");
    await expect(page).toHaveURL(/sort=high/);
    await expect(page).toHaveURL(/[?&]q=zebra(&|$)/);
    await expect(search(page)).toHaveValue("zebra");
    await expect(rows(page)).toHaveCount(1);
    // The other way round: a select, then typing, then both survive.
    await controls(page).getByLabel("Rating").selectOption("7");
    await search(page).fill("quince");
    await expect(page).toHaveURL(/[?&]q=quince(&|$)/);
    await expect(page).toHaveURL(/sort=high/);
    await expect(page).toHaveURL(/minRating=7/);
  });

  test("repeated parameters use the first value and do not crash", async ({ page }) => {
    await signIn(page);
    const response = await page.goto("/journal?q=zebrawood&q=quince");
    expect(response?.status()).toBe(200);
    await expect(search(page)).toHaveValue("zebrawood");
    await expect(rows(page)).toHaveCount(1);
  });
});
