import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { PASSWORD } from "./support/auth";
import { resetDatabase } from "./support/db";
import { composerPanel, assertDisposableDatabase, seedJournal, seedJournalPane, type PaneSeed } from "./support/journal";

// One browser page signed in once for every check: each sign-in and page load is costly on the shared host.
test.describe.configure({ mode: "serial" });

test.describe("Journal detail pane", () => {
  let page: Page;
  let context: BrowserContext;
  let seed: PaneSeed;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    seed = await seedJournalPane();
    // `next dev` compiles a route on first use and reloads open pages while it does; visit the routes once without a browser.
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.3", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal", `/journal?size=10&sel=${seed.weller.longNotes}`]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    // Sign in through the API on the browser's own context: the login and /bottles pages are heavy and this host crashes Chromium on them.
    context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.4" } });
    const response = await context.request.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, headers: { origin: baseURL ?? "" }, timeout: 120_000 });
    expect(response.ok()).toBe(true);
    page = await context.newPage();
  });

  test.afterAll(async () => { await page.context().close(); });

  const pane = () => page.getByTestId("pane");
  const box = async (testId: string, within = pane()) => (await within.getByTestId(testId).first().boundingBox())!;
  async function open(sel: number, extra = "") {
    // This host sometimes crashes the tab (the session lives in the context, so a new tab carries on).
    for (let attempt = 1; ; attempt++) {
      try {
        await page.goto(`/journal?size=10&sel=${sel}${extra}`);
        await expect(pane().getByTestId("pane-selected")).toBeVisible({ timeout: 20_000 });
        // A click before React has hydrated the pane does nothing (the host is slow): wait until it has.
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-testid="pane"]');
          return el !== null && Object.keys(el).some((key) => key.startsWith("__reactFiber"));
        }, undefined, { timeout: 20_000 });
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        await page.close().catch(() => {});
        page = await context.newPage();
      }
    }
  }

  test("the pane reads in order: label box, selected tasting, ratings by version, other pours", async () => {
    await open(seed.weller.longNotes);
    await expect(pane().getByRole("heading", { name: "Pane Weller" })).toBeVisible();
    await expect(pane().getByTestId("pane-meta")).toContainText(/12 pours/);
    await expect(pane().getByRole("link", { name: "Open label page" })).toHaveAttribute("href", `/expressions/${seed.weller.label}`);

    await expect(pane().getByTestId("pane-variant")).toHaveText("Binny's pick · Barrel 12");
    await expect(pane().getByTestId("pane-provenance")).toContainText("Private selection · Picked by Binny's · Single barrel · Barrel 12");
    await expect(pane().getByTestId("pane-date")).toHaveText(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    await expect(pane().getByTestId("pane-selected").getByTestId("rating-bar")).toContainText("7.5");
    for (const label of ["Nose", "Palate", "Finish", "Overall", "Flavors"]) await expect(pane().getByText(label, { exact: true })).toBeVisible();
    await expect(pane().getByTestId("pane-flavors").getByRole("link")).toHaveCount(2);

    await expect(pane().getByTestId("pane-ratings")).toContainText("Ratings by version · average 7.0 · best 8.5");
    const chips = pane().getByTestId("variant-chip");
    await expect(chips).toHaveCount(4);
    await expect(chips.nth(0)).toHaveText("All 12");
    await expect(chips.filter({ hasText: /^Standard 4 · 7\.4$/ })).toHaveCount(1);
    await expect(chips.filter({ hasText: /^Binny's pick · Barrel 12 4 · 6\.8$/ })).toHaveCount(1);
    await expect(chips.filter({ hasText: /^Elsewhere 4 · 6\.8$/ })).toHaveCount(1);
    await expect(pane().getByTestId("other-pour")).toHaveCount(11);
    await expect(pane().getByTestId("other-pour").first().getByTestId("rating-bar")).toBeVisible();

    const [heading, selected, ratings, others] = [await box("pane-heading"), await box("pane-selected"), await box("pane-ratings"), await box("pane-others")];
    expect(heading.y).toBeLessThan(selected.y);
    expect(selected.y + selected.height).toBeLessThanOrEqual(ratings.y + 1);
    expect(ratings.y + ratings.height).toBeLessThanOrEqual(others.y + 1);
    await expect(pane().getByRole("link", { name: "Open bottle page" })).toHaveAttribute("href", `/bottles/${seed.weller.pickBottle}`);
    await expect(pane().getByRole("button", { name: "Pour another" })).toBeVisible();
    await expect(pane().getByRole("button", { name: "Edit tasting" })).toBeVisible();
  });

  test("the buttons stack under the photo for a long tasting and sit in a row for a short one", async () => {
    await open(seed.weller.longNotes);
    const actions = pane().getByTestId("pane-actions");
    await expect(actions).toHaveAttribute("data-layout", "stack");
    const photo = await box("pane-photo");
    const stacked = (await actions.boundingBox())!;
    const selected = await box("pane-selected");
    expect(stacked.y).toBeGreaterThanOrEqual(photo.y + photo.height - 1);
    expect(stacked.x + stacked.width).toBeLessThanOrEqual(selected.x);
    // Four buttons (a bottle pour has Open bottle page and Open label page) need 142px: 4 x 26 + 3 x 6 + 10 above + 10 spare.
    expect(selected.height - photo.height).toBeGreaterThanOrEqual(142);

    await open(seed.short.oneLine);
    await expect(actions).toHaveAttribute("data-layout", "row");
    const card = await box("pane-card");
    const row = (await actions.boundingBox())!;
    const ratings = await box("pane-ratings");
    expect(row.y).toBeGreaterThanOrEqual(card.y + card.height - 1);
    expect(row.y + row.height).toBeLessThanOrEqual(ratings.y + 1);
    expect(row.width).toBeGreaterThan(card.width * 0.9);
    expect((await box("pane-selected")).height - (await box("pane-photo")).height).toBeLessThan(110);

    // The server sends the row placement, so a short tasting never flashes; a long one moves after measuring.
    const html = await (await page.context().request.get(`/journal?size=10&sel=${seed.weller.longNotes}`)).text();
    expect(html).toContain('data-layout="row"');
    expect(html).not.toContain('data-layout="stack"');
  });

  test("a trend dot selects its tasting, moves the ring and sets sel; unrated pours are not in the line", async () => {
    await open(seed.weller.longNotes);
    const dots = pane().getByTestId("trend-dot");
    await expect(dots).toHaveCount(11);
    await expect(pane().locator(`[data-testid="trend-dot"][data-pour="${seed.weller.unrated}"]`)).toHaveCount(0);

    // Keyboard: shift-tab from the first variant chip lands on the last dot, and it shows a focus ring.
    await pane().getByTestId("variant-chip").first().focus();
    await page.keyboard.press("Shift+Tab");
    const focused = pane().locator('[data-testid="trend-dot"]:focus');
    await expect(focused).toHaveCount(1);
    await expect(focused.getByTestId("trend-focus")).toHaveCSS("opacity", "1");
    await expect(pane().getByRole("list", { name: "Other pours" }).getByRole("listitem")).toHaveCount(11);

    const target = seed.weller.ids[1]!;
    await pane().locator(`[data-testid="trend-dot"][data-pour="${target}"]`).click();
    await expect(page).toHaveURL(new RegExp(`sel=${target}(&|$)`));
    await expect(pane().getByTestId("pane-variant")).toHaveText("Standard");
    await expect(pane().getByTestId("pane-provenance")).toHaveText("Standard bottle");
    const cx = await pane().locator(`[data-testid="trend-dot"][data-pour="${target}"] circle`).last().getAttribute("cx");
    await expect(pane().getByTestId("trend-ring")).toHaveAttribute("cx", cx!);
    await expect(page.locator('[data-testid="tasting-row"][aria-current="true"]')).toHaveCount(1);
  });

  test("a pour outside the active filters, picked from Other pours or a trend dot, is shown in the pane with its sel", async () => {
    // "8 and up" leaves only the Weller pours rated 8 or more in the list; the pane's other pours and trend still hold all twelve.
    await open(seed.weller.ids[1]!, "&minRating=8");
    const filtered = await page.getByTestId("tasting-row").count();
    expect(filtered).toBeGreaterThan(0);
    await expect(page.locator(`[data-testid="tasting-row"][href*="sel=${seed.weller.ids[2]}"]`)).toHaveCount(0);
    const target = seed.weller.ids[2]!;
    await pane().getByRole("list", { name: "Other pours" }).locator(`a[href*="sel=${target}"]`).click();
    await expect(page).toHaveURL(new RegExp(`sel=${target}(&|$)`));
    await expect(page).toHaveURL(/minRating=8/);
    await expect(pane().getByTestId("pane-selected")).toContainText("Pane pour 2");
    await expect(pane().getByTestId("pane-selected")).not.toContainText("Pane pour 1");
    await expect(page.getByTestId("tasting-row")).toHaveCount(filtered);

    const dot = seed.weller.ids[3]!;
    await pane().locator(`[data-testid="trend-dot"][data-pour="${dot}"]`).click();
    await expect(page).toHaveURL(new RegExp(`sel=${dot}(&|$)`));
    await expect(pane().getByTestId("pane-selected")).toContainText("Pane pour 3");
    // A stale or foreign sel still falls back to the first row.
    await page.goto(`/journal?size=10&minRating=8&sel=2000000000`);
    await expect(pane().getByTestId("pane-selected")).toBeVisible();
    await expect(page.locator('[data-testid="tasting-row"][aria-current="true"]')).toHaveCount(1);
  });

  test("a variant chip filters the trend and the other pours without touching the URL", async () => {
    await open(seed.weller.ids[1]!);
    const url = page.url();
    await pane().getByTestId("variant-chip").filter({ hasText: /^Standard 4/ }).click();
    await expect(pane().getByTestId("other-pour")).toHaveCount(3);
    await expect(pane().getByTestId("pane-others")).toContainText("Other pours · Standard");
    await expect(pane().locator('[data-testid="trend-dot"][opacity="0.25"]')).toHaveCount(7);
    expect(page.url()).toBe(url);
    await pane().getByTestId("variant-chip").first().click();
    await expect(pane().getByTestId("other-pour")).toHaveCount(11);
    await expect(pane().locator('[data-testid="trend-dot"][opacity="0.25"]')).toHaveCount(0);
  });

  test("an other pour on another page of the list opens that page with the pour highlighted", async () => {
    await open(seed.weller.longNotes);
    await expect(page).not.toHaveURL(/page=/);
    await pane().getByTestId("other-pour").filter({ hasText: "Pane pour 11" }).click();
    await expect(page).toHaveURL(new RegExp(`sel=${seed.weller.oldest}(&|$)`));
    await expect(page).toHaveURL(/page=[2-9]/);
    const current = page.locator('[data-testid="tasting-row"][aria-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current.getByTestId("row-label")).toHaveText("Pane Works Pane Weller");
    await expect(pane().getByTestId("pane-variant")).toHaveText("Elsewhere");
    await expect(pane().getByTestId("pane-provenance")).toContainText("Bar · Corner bar");
  });

  test("Pour another loads the label and bottle into an empty writing area and brings it into view", async () => {
    await open(seed.weller.ids[3]!); // a Binny's pick pour
    await pane().scrollIntoViewIfNeeded();
    await pane().getByRole("button", { name: "Pour another" }).click();
    const panel = composerPanel(page);
    await expect(panel.getByRole("button", { name: /Pane Weller/ })).toBeVisible();
    await expect(panel.getByTestId("bottle-chip")).toContainText("Binny's pick");
    // Group B item 5: the page goes only as far as showing the whole writing area, not to the very top.
    await expect.poll(() => panel.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= -1 && r.bottom <= window.innerHeight + 1; })).toBe(true);

    // A pour with no bottle loads Elsewhere.
    await pane().getByRole("button", { name: "Pour another" }).waitFor();
    await open(seed.weller.ids[2]!);
    await pane().getByRole("button", { name: "Pour another" }).click();
    await expect(panel.getByTestId("source-chip")).toContainText("Bar");
    await expect(panel.getByTestId("bottle-chip")).toContainText("Elsewhere");
    // Editing starts in the writing area (journal-edit.spec.ts covers it); the pour just loaded is a draft, so it asks first.
    await pane().getByRole("button", { name: "Edit tasting" }).click();
    await expect(panel.getByRole("alertdialog")).toContainText("Your pour has an unsaved draft.");
    await panel.getByRole("button", { name: "Discard it and edit" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Editing Pane Works Pane Weller" })).toBeVisible();
    await expect(pane().getByTestId("pane-selected")).toBeVisible();
  });

  test("a label with one tasting shows the first-pour card instead of the trend, and keeps the three buttons", async () => {
    await open(seed.solo.id);
    await expect(pane().getByTestId("pane-meta")).toContainText("1 pour");
    const card = pane().getByTestId("first-pour");
    await expect(card).toContainText("Your first pour");
    await expect(card).toContainText("Pane Solo is just getting started");
    await expect(pane().getByTestId("trend")).toHaveCount(0);
    await expect(pane().getByTestId("pane-others")).toHaveCount(0);
    await expect(pane().getByRole("link", { name: "Open bottle page" })).toHaveAttribute("href", `/bottles/${seed.solo.bottle}`);
    await expect(pane().getByRole("button", { name: "Pour another" })).toBeVisible();
    await expect(pane().getByRole("button", { name: "Edit tasting" })).toBeVisible();
    // The seed has other pours of this spirit, so the card offers a comparison (journal-compare.spec.ts covers what it does).
    await expect(pane().getByRole("button", { name: /Compare with another/ })).toHaveCount(1);
  });

  test("a tasting whose bottle was deleted reads as Elsewhere with Open label page", async () => {
    await open(seed.gone.id);
    await expect(pane().getByTestId("pane-variant")).toHaveText("Elsewhere");
    await expect(pane().getByTestId("pane-provenance")).toHaveCount(0);
    await expect(pane().getByRole("link", { name: "Open label page" })).toHaveAttribute("href", `/expressions/${seed.gone.label}`);
    await expect(pane().getByRole("link", { name: "Open bottle page" })).toHaveCount(0);
  });

  test("an unrated tasting says Not rated, has no ring, and stays out of the averages", async () => {
    await open(seed.weller.unrated);
    await expect(pane().getByTestId("pane-selected")).toContainText("Not rated");
    await expect(pane().getByTestId("rating-bar")).toHaveCount(11); // the other pours only: the selected one has none
    await expect(pane().getByTestId("trend-dot")).toHaveCount(11);
    await expect(pane().getByTestId("trend-ring")).toHaveCount(0);
    await expect(pane().getByTestId("pane-ratings")).toContainText("average 7.0 · best 8.5");
  });
});
