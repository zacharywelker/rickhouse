import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, journalSql, seedJournal } from "./support/journal";

// One signed-in page for every check (each sign-in and page load is costly on the shared host); the checks are independent
// because each one reloads /journal, except that the last one reads what the save test wrote.
test.describe.configure({ mode: "serial" });

const CARAMEL = "bourbon/sweet/confectionary/caramel";
// One label per wheel, with the wheel's id (the dialog's name is the wheel's own).
const WHEEL_LABELS = [
  ["Review Unowned", "Bourbon Flavor Wheel"], ["Wheel Scotch", "Whisky Flavor Wheel"], ["Review Island", "Rum Flavour Wheel"],
  ["Wheel Agave", "Tequila Flavor Wheel"], ["Wheel Cognac", "Brandy Aroma Wheel"], ["Wheel Gin", "Gin Flavour Wheel"],
] as const;

test.describe("Journal flavors row and wheel dialog", () => {
  let page: Page;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.4", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    page = await (await browser.newContext({ baseURL })).newPage();
    await signIn(page);
  });

  test.afterAll(async () => { await page.context().close(); });

  const panel = () => page.getByRole("region", { name: "Tonight's pour" });
  const addChip = () => panel().getByRole("button", { name: "+ Flavors" });
  const find = () => panel().getByRole("combobox", { name: "Find a flavor" });
  const wheelButton = () => panel().getByRole("button", { name: "Open the flavor wheel" });
  const dialog = () => page.getByRole("dialog");
  const slices = () => dialog().getByTestId("wheel-slice");
  const slice = (index: number) => dialog().locator(`[data-testid="wheel-slice"][data-i="${index}"]`);
  const hole = () => dialog().getByTestId("wheel-hole");

  // Page loads are what crash this host's Chromium, so the checks reuse the page: the search box, else "Change label", else load it.
  async function pick(label: string) {
    const search = panel().getByRole("combobox", { name: "Search labels" });
    const change = panel().getByRole("button", { name: /Change label/ });
    if (await search.isVisible()) { /* ready */ } else if (await change.isVisible()) await change.click();
    else await page.goto("/journal");
    await panel().getByRole("combobox", { name: "Search labels" }).fill(label);
    await panel().getByRole("option", { name: new RegExp(label) }).click();
    await expect(panel().getByRole("button", { name: "Save pour" })).toBeEnabled();
  }

  test("a label with no wheel (vodka) has no Flavors row", async () => {
    await pick("Wheel Vodka");
    await expect(panel().getByText("When", { exact: true })).toBeVisible();
    await expect(panel().getByText("Flavors", { exact: true })).toHaveCount(0);
    await expect(addChip()).toHaveCount(0);
    await expect(wheelButton()).toHaveCount(0);
  });

  test("the dashed chip becomes a find chip: matches with their category, Enter adds and stays open, a capsule removes, Escape closes only the chip", async () => {
    await pick("Review Unowned");
    await expect(panel().getByText("Flavors", { exact: true })).toBeVisible();
    await expect(find()).toHaveCount(0);
    await addChip().click();
    await expect(find()).toBeFocused();
    const options = panel().getByRole("listbox", { name: "Flavors" }).getByRole("option");
    await expect(options.first()).toContainText("Browse the flavor wheel");
    await expect(options.first()).toContainText("16 categories. Tap a slice to see its flavors.");
    await expect(panel().getByText("…or type a flavor above")).toBeVisible();

    await find().fill("caram");
    await expect(options.nth(1)).toContainText("caramel");
    await expect(options.nth(1)).toContainText("Sweet");
    await expect(find()).toHaveAttribute("aria-expanded", "true");
    await find().press("Enter");
    await expect(panel().getByRole("button", { name: "Remove caramel" })).toBeVisible();
    await expect(find()).toBeFocused();
    await expect(find()).toHaveValue("");

    // Arrow keys move the active match.
    await find().fill("ca");
    await find().press("ArrowDown");
    const active = await find().getAttribute("aria-activedescendant");
    expect(active).toBeTruthy();
    await expect(panel().locator(`[id="${active}"]`)).toHaveAttribute("aria-selected", "true");

    await find().press("Escape");
    await expect(find()).toHaveCount(0);
    await expect(addChip()).toBeVisible();
    await expect(panel().getByRole("button", { name: /Change label/ })).toBeVisible();
    await expect(panel().getByRole("button", { name: "Remove caramel" })).toBeVisible();

    await panel().getByRole("button", { name: "Remove caramel" }).click();
    await expect(panel().getByRole("button", { name: "Remove caramel" })).toHaveCount(0);
  });

  test("the wheel dialog: 16 slices, picking a category, toggling flavors, the hole and the Picked list; Escape closes only the dialog and returns focus", async () => {
    await pick("Review Unowned");
    await wheelButton().focus();
    await wheelButton().click();
    await expect(dialog()).toBeVisible();
    await expect(slices()).toHaveCount(16);
    await expect(dialog().getByText("Tap a slice, then pick flavors.")).toBeVisible();
    await expect(dialog().getByText(/^From the Council/)).toBeVisible();
    await expect(dialog().getByText("From the The")).toHaveCount(0);

    await slice(11).click(); // Sweet
    await expect(hole()).toContainText("Sweet");
    await expect(hole()).toContainText("none picked");
    await dialog().getByRole("button", { name: "caramel" }).click();
    await dialog().getByRole("button", { name: "vanilla" }).click();
    await expect(dialog().getByRole("button", { name: "caramel" })).toHaveAttribute("aria-pressed", "true");
    await expect(hole()).toContainText("2 picked");
    await expect(dialog().getByTestId("wheel-picked")).toHaveText(/caramel, vanilla/);
    // Another category counts its own flavors; the Picked list keeps everything.
    await slice(3).click(); // Fruity
    await expect(hole()).toContainText("none picked");
    await dialog().getByRole("button", { name: "lemon" }).click();
    await expect(hole()).toContainText("1 picked");
    await expect(dialog().getByTestId("wheel-picked")).toHaveText(/caramel, vanilla, lemon/);
    // Keyboard users choose the category from a list.
    await dialog().getByRole("combobox", { name: "Category" }).selectOption({ label: "Sweet" });
    await expect(hole()).toContainText("2 picked");

    await page.keyboard.press("Escape");
    await expect(dialog()).toHaveCount(0);
    await expect(wheelButton()).toBeFocused();
    await expect(panel().getByRole("button", { name: "Remove caramel" })).toBeVisible();
    await expect(panel().getByRole("button", { name: "Remove vanilla" })).toBeVisible();
    await expect(panel().getByRole("button", { name: "Remove lemon" })).toBeVisible();
    await expect(panel().getByRole("button", { name: /Change label/ })).toBeVisible();
    for (const word of ["caramel", "vanilla", "lemon"]) await panel().getByRole("button", { name: `Remove ${word}` }).click();
  });

  test("saving a pour with flavors stores the keys and resets the flavors", async () => {
    await pick("Review Unowned");
    await addChip().click();
    await find().fill("caramel");
    await find().press("Enter");
    await find().press("Escape");
    await wheelButton().click();
    await slice(3).click();
    await dialog().getByRole("button", { name: "lemon" }).click();
    await page.keyboard.press("Escape");
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("Flavors e2e");
    await panel().getByRole("button", { name: "Save pour" }).click();
    await expect(panel().getByRole("status").filter({ hasText: /Saved/ })).toBeVisible();
    const rows = await journalSql((sql) => sql<{ tags: string[] }[]>`SELECT tags FROM tasting_notes WHERE overall = 'Flavors e2e'`);
    expect(rows).toHaveLength(1);
    expect([...rows[0]!.tags].sort()).toEqual([CARAMEL, "bourbon/fruity/citrus/lemon"].sort());
    await pick("Review Unowned");
    await expect(panel().getByRole("button", { name: /^Remove / })).toHaveCount(0);
  });

  test("every category of every wheel fits the one fixed-size dialog without scrolling", async () => {
    test.setTimeout(600_000);
    let size: { width: number; height: number } | null = null;
    for (const [label, name] of WHEEL_LABELS) {
      await pick(label);
      await wheelButton().click();
      await expect(dialog()).toBeVisible();
      await expect(dialog()).toHaveAccessibleName(new RegExp(name));
      const count = await slices().count();
      expect(count, `${name} slices`).toBeGreaterThan(5);
      for (let index = 0; index < count; index++) {
        await slice(index).click();
        const category = (await hole().locator("[data-testid=wheel-category]").innerText()).trim();
        const fit = await dialog().getByTestId("wheel-chips").evaluate((node) => ({ scroll: node.scrollHeight, client: node.clientHeight }));
        expect(fit.scroll, `${name} / ${category}: chip column scrolls (${fit.scroll} > ${fit.client})`).toBeLessThanOrEqual(fit.client);
        const box = (await dialog().boundingBox())!;
        size ??= { width: box.width, height: box.height };
        expect({ width: box.width, height: box.height }, `${name} / ${category}: dialog size changed`).toEqual(size);
      }
      await page.keyboard.press("Escape");
      await expect(dialog()).toHaveCount(0);
    }
  });

  test("at 864px wide nothing is clipped: the chip column scrolls, its last chip is reachable, the ring and Picked stay visible", async () => {
    await page.setViewportSize({ width: 864, height: 760 });
    try {
      await pick("Review Unowned");
      await wheelButton().click();
      await expect(dialog()).toBeVisible();
      await slice(11).click(); // Sweet, a small category: the reference size
      const small = (await dialog().boundingBox())!;
      await slice(3).click(); // Fruity, the densest
      const big = (await dialog().boundingBox())!;
      expect({ width: big.width, height: big.height }).toEqual({ width: small.width, height: small.height });
      await expect(dialog().getByTestId("wheel-picked")).toBeVisible();
      await expect(slices().first()).toBeVisible();
      // The slice names keep the fixed ink, not a theme color.
      expect(await dialog().locator("svg g[fill]").first().evaluate((node) => getComputedStyle(node).fill)).toBe("rgb(18, 29, 54)");
      const column = dialog().getByTestId("wheel-chips");
      await expect(column).toHaveAccessibleName("Fruity flavors");
      const fit = await column.evaluate((node) => ({ scroll: node.scrollHeight, client: node.clientHeight, overflow: getComputedStyle(node).overflowY }));
      expect(fit.scroll <= fit.client || fit.overflow === "auto" || fit.overflow === "scroll", `Fruity at 864px is clipped: ${JSON.stringify(fit)}`).toBe(true);
      const last = dialog().getByRole("button", { name: "stewed fruit" });
      await last.scrollIntoViewIfNeeded();
      await last.click();
      await expect(last).toHaveAttribute("aria-pressed", "true");
      await last.click();
      await page.keyboard.press("Escape");
      await expect(dialog()).toHaveCount(0);
    } finally {
      await page.setViewportSize({ width: 1280, height: 720 });
    }
  });

  for (const width of [375, 864]) {
    test(`at ${width}px the wheel dialog keeps its flavor chips usable and nothing overflows sideways`, async () => {
      await page.setViewportSize({ width, height: 800 });
      try {
        await pick("Review Unowned");
        await wheelButton().click();
        await expect(dialog()).toBeVisible();
        const chips = dialog().getByTestId("wheel-chips");
        // The category with the most flavors.
        let densest = 0, most = 0;
        for (let index = 0; index < (await slices().count()); index++) {
          await slice(index).click();
          const n = await chips.getByRole("button").count();
          if (n > most) { most = n; densest = index; }
        }
        await slice(densest).click();
        expect((await chips.boundingBox())!.width).toBeGreaterThan(150);
        const last = chips.getByRole("button").last();
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeVisible();
        await last.click();
        await expect(last).toHaveAttribute("aria-pressed", "true");
        await last.click();
        await expect(last).toHaveAttribute("aria-pressed", "false");
        const fit = await page.evaluate(() => {
          const d = document.querySelector('[role="dialog"]')!;
          return { page: document.documentElement.scrollWidth - window.innerWidth, dialog: d.scrollWidth - d.clientWidth };
        });
        expect(fit.page).toBeLessThanOrEqual(0);
        expect(fit.dialog).toBeLessThanOrEqual(0);
        await page.keyboard.press("Escape");
      } finally {
        await page.setViewportSize({ width: 1280, height: 720 });
      }
    });
  }
});
