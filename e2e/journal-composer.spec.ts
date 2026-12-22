import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { POUR_TITLE, composerPanel, assertDisposableDatabase, journalSql, seedJournal } from "./support/journal";

// One browser page signed in once for every check: each sign-in and page load is costly on the shared host.
test.describe.configure({ mode: "serial" });

test.describe("Journal writing area", () => {
  let page: Page;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    // `next dev` compiles a route on first use and reloads open pages while it does; visit the routes once without a browser.
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.2", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    page = await (await browser.newContext({ baseURL })).newPage();
    await signIn(page);
  });

  test.afterAll(async () => { await page.context().close(); });

  const panel = () => composerPanel(page);
  const search = () => panel().getByRole("combobox", { name: "Search labels" });
  const save = () => panel().getByRole("button", { name: "Save pour" });
  const meter = () => panel().getByRole("slider", { name: "Rating" });
  const msg = () => panel().locator("#pour-msg");

  async function open() {
    await page.goto("/journal");
    await expect(search()).toBeVisible();
  }
  async function find(query: string, label: string) {
    await search().fill(query);
    await panel().getByRole("option", { name: new RegExp(label) }).click();
  }

  test("the search lists labels only, with no suggestions before typing", async () => {
    await open();
    await expect(panel().getByRole("heading", { name: POUR_TITLE })).toBeVisible();
    await expect(save()).toBeDisabled();
    await search().focus();
    await expect(panel().getByRole("listbox")).toHaveCount(0);
    await expect(panel().getByRole("option")).toHaveCount(0);

    await search().fill("review");
    const options = panel().getByRole("option");
    await expect(options).toHaveCount(4);
    await expect(options.filter({ hasText: "Copper Lantern" }).filter({ hasText: "Review Focus 1" })).toHaveCount(1);
    await expect(options.filter({ hasText: "Island Glass" }).filter({ hasText: "Review Island" })).toHaveCount(1);
    const add = panel().getByRole("link", { name: /Not here\? Add .review. as a new label/ });
    await expect(add).toBeVisible();
    await expect(add).toHaveAttribute("href", "/expressions/new?name=review");

    // Clearing the box puts the suggestions away again.
    await search().fill("");
    await expect(panel().getByRole("option")).toHaveCount(0);
  });

  test("a label with one bottle preselects it", async () => {
    await open();
    await find("review", "Review Focus 2");
    await expect(panel().getByTestId("bottle-chip")).toContainText("Standard");
    await expect(panel().getByRole("listbox", { name: "Which bottle" })).toHaveCount(0);
    await expect(save()).toBeEnabled();
    // Focus moved on to the bottle chip when the search box went away.
    await expect(panel().getByTestId("bottle-chip")).toBeFocused();
  });

  test("a label with two bottles offers a bottle menu with both variants and Elsewhere", async () => {
    await open();
    await find("review", "Review Focus 1");
    const chip = panel().getByTestId("bottle-chip");
    await expect(chip).toHaveText(/Which bottle\?/);
    await expect(save()).toBeDisabled();
    const menu = page.getByRole("listbox", { name: "Which bottle" });
    await expect(menu).toBeVisible();
    const options = menu.getByRole("option");
    await expect(options).toHaveCount(3);
    await expect(options.nth(0)).toContainText("Standard");
    await expect(options.nth(1)).toContainText("Binny's pick");
    await expect(options.nth(2)).toContainText("Elsewhere");
    await expect(options.nth(2)).toContainText("Bar, sample, bottle share or store pour");

    await options.nth(1).click();
    await expect(chip).toContainText("Binny's pick");
    await expect(save()).toBeEnabled();
    await expect(panel().getByTestId("source-chip")).toHaveCount(0);

    // The menu is still there to change the choice; Elsewhere shows the three joined parts.
    await chip.click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
    await expect(chip).toHaveText(/Elsewhere/);
    await expect(panel().getByTestId("source-chip")).toContainText("Bar");
    await expect(panel().getByRole("textbox", { name: "Where was it" })).toHaveAttribute("placeholder", "Where?");
    await expect(save()).toBeEnabled();
  });

  test("an unowned label goes straight to Elsewhere; the source menu offers its items; the label chip returns to search", async () => {
    await open();
    await find("review", "Review Unowned");
    await expect(panel().getByTestId("elsewhere-label")).toHaveText("Elsewhere");
    await expect(panel().getByTestId("bottle-chip")).toHaveCount(0);
    await expect(save()).toBeEnabled();
    const source = panel().getByTestId("source-chip");
    await expect(source).toContainText("Bar");
    await expect(source).toBeFocused();
    await expect(panel().getByRole("textbox", { name: "Where was it" })).toBeVisible();

    await source.click();
    const menu = page.getByRole("listbox", { name: "Source" });
    await expect(menu.getByRole("option")).toHaveText([/^Bar/, /^Bottle share/, /^Sample/, /^Store pour/]);
    await menu.getByRole("option", { name: "Sample" }).click();
    await expect(source).toContainText("Sample");

    // The label chip: category, brand-less label name, and it goes back to the search to change the label.
    const labelChip = panel().getByRole("button", { name: /Review Unowned.*Change label/ });
    await expect(labelChip).toContainText("Review Unowned");
    await labelChip.click();
    await expect(search()).toBeVisible();
    await expect(search()).toBeFocused();
    await expect(save()).toBeDisabled();
    await expect(panel().getByTestId("source-chip")).toHaveCount(0);
  });

  test("changing the label resets the bottle and source, and keeps what is being written", async () => {
    await open();
    await find("review", "Review Focus 2");
    await panel().getByRole("textbox", { name: "Date" }).fill("12-03-2026");
    await panel().getByRole("button", { name: "+ Nose" }).click();
    await panel().getByRole("textbox", { name: "Nose" }).fill("Vanilla");
    await panel().getByRole("slider", { name: "Rating" }).press("End");

    // An owned bottle, then an unowned label: the source is the default and the place is empty.
    await panel().getByRole("button", { name: /Change label/ }).click();
    await find("review", "Review Unowned");
    await expect(panel().getByTestId("source-chip")).toContainText("Bar");
    await expect(panel().getByRole("textbox", { name: "Where was it" })).toHaveValue("");
    await expect(panel().getByRole("textbox", { name: "Date" })).toHaveValue("12-03-2026");
    await expect(panel().getByRole("textbox", { name: "Nose" })).toHaveValue("Vanilla");
    await expect(meter()).toHaveAttribute("aria-valuenow", "10");

    // Typed place and source do not follow a change of label.
    await panel().getByRole("textbox", { name: "Where was it" }).fill("The Brass Rail");
    await panel().getByTestId("source-chip").click();
    await page.getByRole("listbox", { name: "Source" }).getByRole("option", { name: "Sample" }).click();
    await panel().getByRole("button", { name: /Change label/ }).click();
    await find("review", "Review Focus 1");
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
    await expect(panel().getByTestId("source-chip")).toContainText("Bar");
    await expect(panel().getByRole("textbox", { name: "Where was it" })).toHaveValue("");

    // Elsewhere with a place, then an owned bottle, then Elsewhere again: the place is gone.
    await panel().getByRole("textbox", { name: "Where was it" }).fill("Home bar");
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Standard/ }).click();
    await expect(panel().getByRole("textbox", { name: "Where was it" })).toHaveCount(0);
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
    await expect(panel().getByRole("textbox", { name: "Where was it" })).toHaveValue("");
  });

  test("Enter while a newer search is in flight does not choose from the older list", async () => {
    await open();
    await search().fill("review");
    await expect(panel().getByRole("option")).toHaveCount(4);
    await search().press("ArrowDown");
    // Hold every server-action answer back for a moment.
    await page.route("**/journal*", async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });
    await search().fill("review focus");
    await search().press("Enter");
    await panel().getByRole("option").first().click({ force: true });
    await expect(search()).toBeVisible();
    await expect(panel().getByRole("button", { name: /Change label/ })).toHaveCount(0);
    // The answer for the current query arrives and replaces the list; now it can be chosen from.
    await expect(panel().getByRole("option")).toHaveCount(2);
    await page.unroute("**/journal*");
    await panel().getByRole("option", { name: /Review Focus 2/ }).click();
    await expect(panel().getByRole("button", { name: /Review Focus 2.*Change label/ })).toBeVisible();
  });

  test("the rating meter: click, keys, and a number you can type", async () => {
    await open();
    await find("review", "Review Unowned");
    const number = panel().getByRole("button", { name: /^Rating .*Click to type a value$/ });
    await expect(meter()).not.toHaveAttribute("aria-valuenow", /.+/);

    const box = (await meter().boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
    await expect(meter()).toHaveAttribute("aria-valuenow", "7.5");
    await expect(number).toHaveText("7.5 / 10");
    await expect(number).toHaveAccessibleName("Rating 7.5 out of 10. Click to type a value");

    await meter().press("ArrowRight");
    await expect(meter()).toHaveAttribute("aria-valuenow", "8");
    await meter().press("Home");
    await expect(meter()).toHaveAttribute("aria-valuenow", "0");
    await meter().press("End");
    await expect(meter()).toHaveAttribute("aria-valuenow", "10");
    // Alt+Arrow is the browser's, not the meter's.
    await meter().press("Alt+ArrowLeft");
    await expect(meter()).toHaveAttribute("aria-valuenow", "10");
    await meter().press("Delete");
    await expect(meter()).not.toHaveAttribute("aria-valuenow", /.+/);
    await expect(number).toHaveText("— / 10");

    const typed = () => panel().getByRole("textbox", { name: "Rating, 0 to 10" });
    await number.click();
    await typed().fill("4.74");
    await typed().press("Enter");
    await expect(meter()).toHaveAttribute("aria-valuenow", "4.5");
    await expect(msg()).toHaveText("Rounded to 4.5");

    await panel().getByRole("button", { name: /^Rating 4.5/ }).click();
    await typed().fill("15");
    await typed().press("Enter");
    await expect(meter()).toHaveAttribute("aria-valuenow", "10");
    await expect(msg()).toHaveText("10 is the top");

    // Escape cancels; text that is not a number (even one that starts with digits) leaves the value as it was.
    await panel().getByRole("button", { name: /^Rating 10/ }).click();
    await typed().fill("3");
    await typed().press("Escape");
    await expect(meter()).toHaveAttribute("aria-valuenow", "10");
    for (const bad of ["abc", "5abc", "4,5"]) {
      await panel().getByRole("button", { name: /^Rating 10/ }).click();
      await typed().fill(bad);
      await typed().press("Enter");
      await expect(meter()).toHaveAttribute("aria-valuenow", "10");
      await expect(msg()).toHaveText("Enter 0 to 10");
    }

    // Empty clears.
    await panel().getByRole("button", { name: /^Rating 10/ }).click();
    await typed().fill("");
    await typed().press("Enter");
    await expect(meter()).not.toHaveAttribute("aria-valuenow", /.+/);
  });

  test("the date chip takes a typed date; the note chips open in order and fold back", async () => {
    await open();
    await find("review", "Review Unowned");
    const date = panel().getByRole("textbox", { name: "Date" });
    await date.fill("12-03-2026");
    await expect(date).toHaveValue("12-03-2026");
    await panel().getByRole("button", { name: "Open calendar" }).click();
    await expect(page.getByRole("dialog", { name: /Calendar for Date/ })).toBeVisible();
    await page.keyboard.press("Escape");

    const chips = panel().getByTestId("note-chips").getByRole("button");
    await expect(chips).toHaveText(["+ Nose", "+ Palate", "+ Finish", "+ Overall"]);

    // Open Overall first, then Nose: rows still stand in the fixed order.
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("x");
    await panel().getByRole("button", { name: "+ Nose" }).click();
    const rows = panel().getByTestId("note-row").getByRole("textbox");
    await expect(rows).toHaveCount(2);
    await expect(panel().getByTestId("note-row").locator("label")).toHaveText(["Nose", "Overall"]);
    await expect(chips).toHaveText(["+ Palate", "+ Finish"]);

    await panel().getByRole("textbox", { name: "Nose" }).fill("Vanilla");
    await panel().getByRole("textbox", { name: "Overall" }).fill("");
    await panel().getByRole("textbox", { name: "Nose" }).focus();
    await expect(panel().getByRole("textbox", { name: "Overall" })).toHaveCount(0);
    await expect(panel().getByRole("textbox", { name: "Nose" })).toHaveValue("Vanilla");
    await expect(chips).toHaveText(["+ Palate", "+ Finish", "+ Overall"]);
    await panel().getByRole("textbox", { name: "Nose" }).fill("");
    await panel().getByRole("textbox", { name: "Date" }).focus();
    await expect(panel().getByTestId("note-row")).toHaveCount(0);
    await expect(chips).toHaveText(["+ Nose", "+ Palate", "+ Finish", "+ Overall"]);
  });

  test("?pour= opens the writing area with that bottle chosen; a foreign or unknown id is ignored", async () => {
    const bottleId = await journalSql(async (sql) => (await sql<{ id: number }[]>`SELECT id FROM bottles WHERE is_single_barrel AND picked_by = ${"Binny's"} AND status IN ('owned', 'open') ORDER BY id LIMIT 1`)[0]!.id);
    await page.goto(`/journal?pour=${bottleId}`);
    await expect(panel().getByTestId("bottle-chip")).toBeVisible();
    await expect(search()).toHaveCount(0);
    await page.goto("/journal?pour=999999999");
    await expect(search()).toBeVisible();
    await expect(panel().getByTestId("bottle-chip")).toHaveCount(0);
  });

  test("Log a tasting on the bottle page lands on /journal?pour= with that bottle chosen", async () => {
    const bottleId = await journalSql(async (sql) => (await sql<{ id: number }[]>`SELECT id FROM bottles WHERE is_single_barrel AND picked_by = ${"Binny's"} AND status IN ('owned', 'open') ORDER BY id LIMIT 1`)[0]!.id);
    await page.goto(`/bottles/${bottleId}`);
    await page.getByTestId("journal-pane").getByRole("link", { name: "Log a tasting" }).click();
    await expect(page).toHaveURL(`/journal?pour=${bottleId}`);
    await expect(panel().getByTestId("bottle-chip")).toBeVisible();
  });

  for (const width of [864, 375]) {
    test(`the page has no horizontal scroll at ${width}px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await open();
      await find("review", "Review Focus 1");
      await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
      await panel().getByRole("button", { name: "+ Nose" }).click();
      await expect(panel().getByTestId("source-chip")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.setViewportSize({ width: 1280, height: 1000 });
    });
  }
});
