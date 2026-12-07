import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, seedJournal, seedJournalCompare, type CompareSeed } from "./support/journal";

// One browser page signed in once for every check: each sign-in and page load is costly on the shared host.
test.describe.configure({ mode: "serial" });

test.describe("Journal compare", () => {
  let page: Page;
  let context: BrowserContext;
  let seed: CompareSeed;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    seed = await seedJournalCompare();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.5", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal", `/journal?sel=${seed.ids[0]}&cmp=${seed.ids[0]},${seed.ids[1]}&compare=1`]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.6" } });
    const response = await context.request.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, headers: { origin: baseURL ?? "" }, timeout: 120_000 });
    expect(response.ok()).toBe(true);
    page = await context.newPage();
  });

  test.afterAll(async () => { await page.context().close(); });

  const rows = () => page.getByTestId("tasting-row").filter({ hasText: /Cmp (Alpha|Beta)/ });
  const badge = (row: Locator) => row.getByRole("checkbox");
  const tray = () => page.getByTestId("compare-tray");
  const view = () => page.getByTestId("compare");
  const columns = () => view().getByTestId("compare-column");
  const cmpParam = () => new URL(page.url()).searchParams.get("cmp");

  /** This host sometimes crashes the tab (the session lives in the context, so a new tab carries on). */
  async function open(path: string) {
    for (let attempt = 1; ; attempt++) {
      try {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: "History" })).toBeVisible({ timeout: 20_000 });
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-testid="tasting-row"], [data-testid="compare"], [data-testid="history-empty"]');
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

  /** Ticks the given rows in order, waiting for each to register (every tick is a server round trip). */
  async function tick(...indexes: number[]) {
    for (const [n, index] of indexes.entries()) {
      await badge(rows().nth(index)).click();
      await expect(tray()).toContainText(`${n + 1} selected`);
    }
  }

  test("a round tick badge shows on hover or focus, then stays on every row once one is chosen", async () => {
    await open("/journal");
    await expect(rows()).toHaveCount(5);
    const selectedBefore = await page.locator('[data-testid="tasting-row"][aria-current="true"]').innerText();

    await page.mouse.move(0, 0);
    await expect(badge(rows().nth(1))).toHaveCSS("opacity", "0");
    await expect(tray()).toHaveCount(0);
    await rows().nth(1).hover();
    await expect(badge(rows().nth(1))).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    await expect(badge(rows().nth(1))).toHaveCSS("opacity", "0");
    await badge(rows().nth(2)).focus();
    await expect(badge(rows().nth(2))).toHaveCSS("opacity", "1");
    await page.locator("body").click({ position: { x: 1, y: 1 } });

    // The badge is a checkbox named for the pour, sits on the photo's corner and clear of the 4px selection bar.
    const first = badge(rows().first());
    await expect(first).toHaveAttribute("aria-checked", "false");
    await expect(first).toHaveAccessibleName(/^Select for comparing: the pour of [A-Z][a-z]{2} \d{1,2}$/);
    const rowBox = (await rows().first().boundingBox())!;
    const thumb = (await rows().first().getByTestId("row-thumb").boundingBox())!;
    const tickBox = (await first.boundingBox())!;
    expect(tickBox.width).toBeGreaterThanOrEqual(18);
    expect(tickBox.width).toBeLessThanOrEqual(20);
    expect(Math.abs(tickBox.x + tickBox.width / 2 - thumb.x)).toBeLessThanOrEqual(8);
    expect(tickBox.x - rowBox.x).toBeGreaterThanOrEqual(4 + 8);

    await tick(3);
    await expect(badge(rows().nth(3))).toHaveAttribute("aria-checked", "true");
    await expect(rows().nth(3).getByTestId("row-thumb")).toHaveCSS("outline-style", "solid");
    await page.mouse.move(0, 0);
    for (const index of [0, 1, 2, 4]) await expect(badge(rows().nth(index))).toHaveCSS("opacity", "1");
    await expect(tray()).toContainText("1 selected");
    expect(cmpParam()).not.toBeNull();
    // Choosing never changes which tasting is selected, and the URL gained no sel.
    expect(new URL(page.url()).searchParams.has("sel")).toBe(false);
    expect(await page.locator('[data-testid="tasting-row"][aria-current="true"]').innerText()).toBe(selectedBefore);
    await expect(page.getByTestId("pane")).toBeVisible();
  });

  test("at most four can be chosen, the fifth is disabled, and the others stay removable", async () => {
    await open("/journal");
    await expect(tray()).toHaveCount(0);
    await expect(tray().getByRole("button", { name: "Compare" })).toHaveCount(0);
    await tick(0);
    await expect(tray().getByRole("button", { name: "Compare" })).toBeDisabled();
    await tick(1);
    await expect(tray().getByRole("button", { name: "Compare" })).toBeEnabled();
    await badge(rows().nth(2)).click();
    await expect(tray()).toContainText("3 selected");
    await badge(rows().nth(3)).click();
    await expect(tray()).toContainText("4 selected");

    const fifth = badge(rows().nth(4));
    await expect(fifth).toHaveAttribute("aria-disabled", "true");
    await expect(fifth).toBeDisabled();
    await fifth.click({ force: true });
    await expect(tray()).toContainText("4 selected");
    expect((cmpParam() ?? "").split(",")).toHaveLength(4);

    await badge(rows().nth(1)).click();
    await expect(tray()).toContainText("3 selected");
    await expect(fifth).not.toBeDisabled();

    await tray().getByRole("button", { name: "Clear" }).click();
    await expect(tray()).toHaveCount(0);
    expect(cmpParam()).toBeNull();
    await expect(badge(rows().nth(0))).toHaveAttribute("aria-checked", "false");
  });

  test("rapid ticks without waiting all register, in click order, and the count is announced", async () => {
    await open("/journal");
    await expect(tray()).toHaveCount(0);
    for (const index of [0, 1, 2]) await badge(rows().nth(index)).click();
    await expect(tray()).toContainText("3 selected");
    await expect(tray().getByRole("status")).toHaveText("3 selected");
    await expect.poll(() => cmpParam()).toBe(seed.ids.slice(0, 3).join(","));
    await tray().getByRole("button", { name: "Clear" }).click();
    await expect(tray()).toHaveCount(0);
    await tick(0);
    await expect(tray().getByRole("status")).toHaveText("1 selected");
    await tick(1);
    await expect(tray().getByRole("status")).toHaveText("2 selected");
    await tray().getByRole("button", { name: "Clear" }).click();
  });

  test("Other pours rows carry the same badge and choosing from there leaves the selection alone", async () => {
    await open(`/journal?sel=${seed.ids[0]}`);
    const others = page.getByTestId("other-pour");
    await expect(others).toHaveCount(2);
    const tick0 = badge(others.first());
    await expect(tick0).toHaveAttribute("aria-checked", "false");
    await expect(tick0).toHaveAccessibleName(/^Select for comparing: the pour of /);
    await page.mouse.move(0, 0);
    await expect(tick0).toHaveCSS("opacity", "0");
    await tick0.click();
    await expect(tray()).toContainText("1 selected");
    await expect(page).toHaveURL(new RegExp(`sel=${seed.ids[0]}(&|$)`));
    await expect(tick0).toHaveAttribute("aria-checked", "true");
    await page.mouse.move(0, 0);
    await expect(badge(others.nth(1))).toHaveCSS("opacity", "1");
    await tray().getByRole("button", { name: "Clear" }).click();
    await expect(tray()).toHaveCount(0);
  });

  test("Compare opens a full-width view across labels with the notes side by side", async () => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await open("/journal");
    // Chosen in this order: Alpha 6.0, Beta (unrated), Alpha 9.0. The last has the highest rating and still comes last.
    await tick(0, 1, 2);
    await tray().getByRole("button", { name: "Compare" }).click();
    await expect(view()).toBeVisible();
    await expect(page).toHaveURL(/compare=1/);
    await expect(columns()).toHaveCount(3);
    await expect(page.getByRole("list", { name: "Tastings" })).toHaveCount(0);
    await expect(page.getByTestId("pane")).toHaveCount(0);
    await expect(tray()).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Back to history/ })).toBeVisible();

    const names = await columns().getByTestId("compare-label").allInnerTexts();
    expect(names).toEqual(["Cmp Works Cmp Alpha", "Cmp Works Cmp Beta", "Cmp Works Cmp Alpha"]);
    await expect(columns().first().getByTestId("compare-label")).toHaveAttribute("href", /\/expressions\/\d+$/);
    for (const column of await columns().all()) {
      await expect(column.getByTestId("compare-photo")).toBeVisible();
      await expect(column.getByTestId("compare-variant")).toBeVisible();
      await expect(column.getByTestId("compare-date")).toHaveText(/[A-Z][a-z]{2} \d{1,2}/);
    }
    // Ratings in selection order, one of them unrated.
    await expect(columns().nth(0).getByTestId("rating-bar")).toContainText("6.0");
    await expect(columns().nth(1)).toContainText("Not rated");
    await expect(columns().nth(2).getByTestId("rating-bar")).toContainText("9.0");
    // The four notes, side by side.
    for (const [index, word] of ["First", "Second", "Third"].entries()) {
      for (const part of ["nose", "palate", "finish", "overall"]) await expect(view().locator(`[data-col="${index}"]`).filter({ hasText: `${word} ${part}` })).toHaveCount(1);
    }
    for (const label of ["Nose", "Palate", "Finish", "Overall"]) await expect(view().getByText(label, { exact: true })).toHaveCount(1);
    // Equal widths, within the 900px page.
    const widths = await columns().evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
    const box = (await view().boundingBox())!;
    expect(box.width).toBeGreaterThan(780);

    // Flavors in every pour are marked shared; one only in a single pour is not.
    const flavor = (column: number, word: string) => view().locator(`[data-col="${column}"]`).getByTestId("compare-flavor").filter({ hasText: word });
    for (const column of [0, 1, 2]) await expect(flavor(column, "caramel")).toHaveAttribute("data-kind", "shared");
    await expect(flavor(0, "vanilla")).toHaveAttribute("data-kind", "unique");
    await expect(flavor(1, "cinnamon")).toHaveAttribute("data-kind", "unique");
    await expect(flavor(2, "oak")).toHaveAttribute("data-kind", "unique");
    await expect(view()).toContainText("Flavors in every pour are marked");

    // Read-only and unranked: no baseline, no "Highest" badge, no ranking control.
    await expect(view().getByText(/highest|best|baseline|rank/i)).toHaveCount(0);
    await expect(view().getByRole("combobox")).toHaveCount(0);
    await expect(view().getByRole("button", { name: /baseline|sort|rank/i })).toHaveCount(0);

    // The choice and the open view live in the URL.
    const url = page.url();
    await page.reload();
    await expect(columns()).toHaveCount(3);
    expect(page.url()).toBe(url);
    await page.getByRole("link", { name: /Back to history/ }).click();
    await expect(view()).toHaveCount(0);
    await expect(rows()).toHaveCount(5);
    await expect(tray()).toContainText("3 selected");
    expect((cmpParam() ?? "").split(",")).toHaveLength(3);
    expect(new URL(page.url()).searchParams.has("compare")).toBe(false);
    await page.goBack();
    await expect(columns()).toHaveCount(3);
    await page.goBack();
    await expect(view()).toHaveCount(0);
  });

  test("columns stay in selection order, not rating order", async () => {
    await open("/journal");
    await tick(4, 0, 2); // 8.0, 6.0, 9.0
    await tray().getByRole("button", { name: "Compare" }).click();
    await expect(columns()).toHaveCount(3);
    const ratings = await columns().getByTestId("rating-bar").evaluateAll((els) => els.map((el) => el.textContent?.slice(0, 3)));
    expect(ratings).toEqual(["8.0", "6.0", "9.0"]);
  });

  test("Remove drops a column and the view closes below two", async () => {
    await open("/journal");
    await tick(0, 1, 2);
    await tray().getByRole("button", { name: "Compare" }).click();
    await expect(columns()).toHaveCount(3);
    await columns().nth(1).getByRole("button", { name: /Remove/ }).click();
    await expect(columns()).toHaveCount(2);
    await expect(columns().nth(0).getByTestId("rating-bar")).toContainText("6.0");
    await expect(columns().nth(1).getByTestId("rating-bar")).toContainText("9.0");
    await columns().nth(0).getByRole("button", { name: /Remove/ }).click();
    await expect(view()).toHaveCount(0);
    await expect(rows()).toHaveCount(5);
    await expect(tray()).toContainText("1 selected");
    await tray().getByRole("button", { name: "Clear" }).click();
  });

  test("four columns fit at 864px without sideways scrolling", async () => {
    await page.setViewportSize({ width: 864, height: 1000 });
    await open("/journal");
    await tick(0, 1, 2, 3);
    await tray().getByRole("button", { name: "Compare" }).click();
    await expect(columns()).toHaveCount(4);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const inside = await view().evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(inside).toBeLessThanOrEqual(0);
    const edges = await columns().evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
    expect(Math.max(...edges)).toBeLessThanOrEqual(864);
    await page.setViewportSize({ width: 1280, height: 1000 });
  });

  test("four columns fit at 375px: no sideways scroll and every Remove button is on screen", async () => {
    await page.setViewportSize({ width: 375, height: 900 });
    await open("/journal");
    await tick(0, 1, 2, 3);
    await tray().getByRole("button", { name: "Compare" }).click();
    await expect(columns()).toHaveCount(4);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    for (const button of await view().getByRole("button", { name: /Remove/ }).all()) {
      await expect(button).toBeVisible();
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    for (const photo of await view().getByTestId("compare-photo").all()) {
      const box = (await photo.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    await page.setViewportSize({ width: 1280, height: 1000 });
  });

  test("stale, foreign and malformed ids are dropped without a crash", async () => {
    const [a, b] = seed.ids;
    await open(`/journal?cmp=${a},abc,${seed.gone},${seed.foreign}&compare=1`);
    // One real pour is left: the list shows, with the true count.
    await expect(view()).toHaveCount(0);
    await expect(rows()).toHaveCount(5);
    await expect(tray()).toContainText("1 selected");

    await open(`/journal?cmp=${a},abc,999999,${seed.foreign},${b}&compare=1`);
    await expect(columns()).toHaveCount(2);
    await expect(view()).not.toContainText("Foreign");

    await open(`/journal?cmp=1,abc,999999,2&compare=1`);
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  });

  test("the first-pour card's Compare link picks the spirit and starts a comparison on the list", async () => {
    await open(`/journal?sel=${seed.solo}`);
    const first = page.getByTestId("first-pour");
    await expect(first).toBeVisible();
    await first.getByRole("button", { name: /Compare with another/ }).click();
    await expect(page).toHaveURL(/category=/);
    await expect(page).toHaveURL(new RegExp(`cmp=${seed.solo}(&|$)`));
    await expect(page).not.toHaveURL(/compare=1/);
    await expect(tray()).toContainText("1 selected");
    await expect(page.getByTestId("tasting-row").filter({ hasText: "Cmp Solo" })).toHaveCount(1);
    await tray().getByRole("button", { name: "Clear" }).click();
  });
});
