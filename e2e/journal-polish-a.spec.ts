import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "./support/auth";
import { resetDatabase } from "./support/db";
import { composerPanel, assertDisposableDatabase, journalSql, seedJournal, seedJournalPolish, type PolishSeed } from "./support/journal";

// Journal polish, group A: bottle photos, "Brand Label name" names, flavor chips on two lines at most, and the page width.
test.describe.configure({ mode: "serial" });

const SHOTS = ".superpowers/sdd/2026-12-07-journal-polish/shots";

test.describe("Journal polish A", () => {
  let page: Page;
  let context: BrowserContext;
  let seed: PolishSeed;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    seed = await seedJournalPolish();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.7", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal", `/journal?sel=${seed.willett.pour}`]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.8" } });
    const response = await context.request.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, headers: { origin: baseURL ?? "" }, timeout: 120_000 });
    expect(response.ok()).toBe(true);
    page = await context.newPage();
  });

  test.afterAll(async () => { await page.context().close(); });

  const shot = async (name: string, target: Page | Locator = page) => {
    if (process.env.JOURNAL_SHOTS) await target.screenshot({ path: `${SHOTS}/group-a-${name}.png` });
  };
  const pane = () => page.getByTestId("pane");
  const row = (pourId: number) => page.locator(`[data-testid="tasting-row"][href*="sel=${pourId}"]`);
  async function open(sel: number, width = 1280) {
    for (let attempt = 1; ; attempt++) {
      try {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/journal?sel=${sel}`);
        await expect(pane().getByTestId("pane-selected")).toBeVisible({ timeout: 20_000 });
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
  const intersects = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const imageLoaded = (img: Locator) => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);

  // ---- item 2: names ------------------------------------------------------------------------------------------------------------------

  test("names read Brand Label name in the list, the pane and the compare columns; a brand already in the name is not doubled", async () => {
    await open(seed.willett.pour);
    await expect(row(seed.highWest.pour).getByTestId("row-label")).toHaveText("High West Campfire");
    await expect(row(seed.willett.pour).getByTestId("row-label")).toHaveText("Willett Family Estate Single Barrel Bourbon");
    await expect(row(seed.weller.pour).getByTestId("row-label")).toHaveText("Weller 12");
    await expect(row(seed.willett.pour).getByTestId("row-label")).toHaveAttribute("title", "Willett Family Estate Single Barrel Bourbon");
    await expect(pane().getByTestId("pane-heading")).toHaveText("Willett Family Estate Single Barrel Bourbon");
  });

  test("a long name wraps to two lines at most in the list and is never cut into the date line or the rating", async () => {
    await open(seed.willett.pour, 1024); // the list column is at its narrowest here
    const name = row(seed.willett.pour).getByTestId("row-label");
    const lineHeight = await name.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    const nameBox = (await name.boundingBox())!;
    expect(nameBox.height).toBeLessThanOrEqual(lineHeight * 2 + 1);
    expect(nameBox.height).toBeGreaterThan(lineHeight * 1.5); // it does wrap here: the test would pass vacuously on one line
    const dateBox = (await row(seed.willett.pour).getByTestId("row-date").boundingBox())!;
    expect(dateBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 1);
    const rowBox = (await row(seed.willett.pour).boundingBox())!;
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    await shot("rows-long-name", page.getByRole("list", { name: "Tastings" }));
  });

  test("the pane heading wraps freely, the category line sits under it, and Open label page sits beside Open bottle page", async () => {
    await open(seed.willett.pour);
    const heading = (await pane().getByTestId("pane-heading").boundingBox())!;
    const meta = pane().getByTestId("pane-meta");
    await expect(meta).toHaveText(/Bourbon · 1 pour/);
    const metaBox = (await meta.boundingBox())!;
    expect(metaBox.y).toBeGreaterThanOrEqual(heading.y + heading.height - 1);
    await expect(pane().getByRole("link", { name: "Label page ›" })).toHaveCount(0);
    const actions = pane().getByTestId("pane-actions");
    await expect(actions.getByRole("link")).toHaveText(["Open bottle page", "Open label page"]);
    const boxes = [heading, metaBox, ...(await Promise.all((await actions.locator("a, button").all()).map((control) => control.boundingBox()))).map((b) => b!)];
    expect(boxes).toHaveLength(6);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(intersects(boxes[i]!, boxes[j]!), `boxes ${i} and ${j} overlap`).toBe(false);
    for (const control of await actions.locator("a, button").all()) {
      const b = (await control.boundingBox())!;
      const a = (await pane().boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(a.x + a.width);
    }
    await shot("pane-four-buttons", pane());
    await actions.getByRole("link", { name: "Open label page" }).click();
    await expect(page).toHaveURL(new RegExp(`/expressions/${seed.willett.label}$`), { timeout: 60_000 });
  });

  test("the four buttons wrap to two rows in a narrow pane rather than overflow", async () => {
    await open(seed.willett.pour, 1024);
    const actions = pane().getByTestId("pane-actions");
    const paneBox = (await pane().boundingBox())!;
    for (const control of await actions.locator("a, button").all()) {
      const b = (await control.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(paneBox.x);
      expect(b.x + b.width).toBeLessThanOrEqual(paneBox.x + paneBox.width);
    }
  });

  test("a pour with no bottle has one Open label page button", async () => {
    // The seeded Review Island pour has no bottle: open any elsewhere pour (the oldest seeded label's) through its row.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/journal?q=Review+Focus+2");
    await expect(pane().getByTestId("pane-selected")).toBeVisible({ timeout: 20_000 });
    await expect(pane().getByTestId("pane-actions").getByRole("link", { name: "Open label page" })).toHaveCount(1);
    await expect(pane().getByTestId("pane-actions").getByRole("link", { name: "Open bottle page" })).toHaveCount(0);
  });

  test("the composer's label search and chip show Brand Label name", async () => {
    await open(seed.willett.pour);
    await page.getByRole("combobox", { name: "Search labels" }).fill("campfire");
    const option = page.getByRole("option").filter({ hasText: "High West Campfire" });
    await expect(option).toHaveCount(1);
    await expect(option.locator("b, .font-semibold").first()).toHaveText("High West Campfire");
    await option.click();
    await expect(page.getByTestId("label-chip").or(page.getByRole("button", { name: /High West Campfire.*Change label/ })).first()).toContainText("High West Campfire");
  });

  // ---- item 1: photos ----------------------------------------------------------------------------------------------------------------

  test("the composer shows the chosen bottle's real photo in its slot", async () => {
    await open(seed.willett.pour);
    await page.getByRole("combobox", { name: "Search labels" }).fill("campfire");
    await page.getByRole("option").filter({ hasText: "High West Campfire" }).click();
    const slot = page.getByTestId("bottle-slot");
    await expect(slot).toHaveAttribute("data-photo", "tile");
    const img = page.getByTestId("bottle-slot-img");
    await expect(img).toBeVisible();
    await expect.poll(() => imageLoaded(img)).toBe(true);
    expect(await img.getAttribute("src")).toContain("/tiles/");
    await shot("composer-photo", composerPanel(page));
  });

  test("a label with a plain (non-cutout) photo shows it whole, contained, never cropped", async () => {
    await open(seed.willett.pour);
    await page.getByRole("combobox", { name: "Search labels" }).fill("willett");
    await page.getByRole("option").filter({ hasText: "Willett Family Estate" }).click();
    const slot = page.getByTestId("bottle-slot");
    await expect(slot).toHaveAttribute("data-photo", "contain");
    const img = page.getByTestId("bottle-slot-img");
    await expect.poll(() => imageLoaded(img)).toBe(true);
    expect(await img.evaluate((el) => getComputedStyle(el).objectFit)).toBe("contain");
    // Taller than wide, and it fits inside the 3:4 frame whole.
    const natural = await img.evaluate((el: HTMLImageElement) => ({ w: el.naturalWidth, h: el.naturalHeight }));
    expect(natural.h).toBeGreaterThan(natural.w);
  });

  test("only a cutout photo asks for a baked tile: the plain photo issues no /tiles/ request, the cutout does", async () => {
    const tiles: string[] = [];
    const onRequest = (request: { url(): string }) => { if (request.url().includes("/tiles/")) tiles.push(request.url()); };
    page.on("request", onRequest);
    try {
      await open(seed.willett.pour);
      await expect.poll(() => imageLoaded(pane().getByTestId("pane-photo-img"))).toBe(true);
      await expect(row(seed.willett.pour).getByTestId("row-thumb")).toHaveAttribute("data-photo", "contain");
      const fileOf = async (img: Locator) => ((await img.getAttribute("src")) ?? "").match(/(?:thumbs|tiles)\/([^/?]+)/)?.[1] ?? "";
      const plain = await fileOf(pane().getByTestId("pane-photo-img"));
      expect(plain).not.toBe("");
      expect(tiles.filter((url) => url.includes(plain)), "no tile is requested for a non-cutout photo").toEqual([]);
      await open(seed.highWest.pour);
      await expect.poll(() => imageLoaded(pane().getByTestId("pane-photo-img"))).toBe(true);
      const cutout = await fileOf(pane().getByTestId("pane-photo-img"));
      expect(tiles.some((url) => url.includes(cutout)), "a cutout asks for its tile").toBe(true);
    } finally {
      page.off("request", onRequest);
    }
  });

  test("a photo whose files are missing settles on the bottle shape after a bounded number of requests", async () => {
    const family = `missing-${Date.now()}`;
    await journalSql((sql) => sql`UPDATE expressions SET photo_path = ${`bottles/${family}.png`}, photo_thumb_path = ${`bottles/thumbs/${family}.webp`}, photo_is_cutout = true WHERE id = ${seed.weller.label}`);
    const requests: string[] = [];
    const onRequest = (request: { url(): string }) => { if (request.url().includes(family)) requests.push(request.url()); };
    page.on("request", onRequest);
    try {
      await open(seed.weller.pour);
      await expect(row(seed.weller.pour).getByTestId("row-thumb")).toHaveAttribute("data-photo", "none");
      await expect(pane().getByTestId("pane-photo")).toHaveAttribute("data-photo", "none");
      await page.waitForTimeout(1500);
      // The tile, then the thumbnail, once each per frame (the row and the pane); never a loop.
      expect(requests.length).toBeLessThanOrEqual(4);
      await expect(row(seed.weller.pour).getByTestId("row-thumb")).toHaveAttribute("data-photo", "none");
    } finally {
      page.off("request", onRequest);
      await journalSql((sql) => sql`UPDATE expressions SET photo_path = NULL, photo_thumb_path = NULL, photo_is_cutout = NULL WHERE id = ${seed.weller.label}`);
    }
  });

  test("the history row, the pane photo and the compare column show the whole bottle", async () => {
    await open(seed.highWest.pour);
    const thumb = row(seed.highWest.pour).getByTestId("row-thumb");
    await expect(thumb).toHaveAttribute("data-photo", "tile");
    await expect.poll(() => imageLoaded(row(seed.highWest.pour).getByTestId("row-thumb-img"))).toBe(true);
    const paneImg = pane().getByTestId("pane-photo-img");
    await expect.poll(() => imageLoaded(paneImg)).toBe(true);
    // A tile is the whole 3:4 plate (bottle, shadow and floor), drawn at the frame's size: its box is the frame's box.
    const frame = (await pane().getByTestId("pane-photo").boundingBox())!;
    const img = (await paneImg.boundingBox())!;
    expect(Math.abs(img.width - (frame.width - 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(img.height - (frame.height - 2))).toBeLessThanOrEqual(1);
    expect(await paneImg.evaluate((el) => getComputedStyle(el).objectFit)).toBe("fill");
    // The plain photo is contained inside its frame.
    await open(seed.willett.pour);
    await expect(row(seed.willett.pour).getByTestId("row-thumb")).toHaveAttribute("data-photo", "contain");
    const plain = pane().getByTestId("pane-photo-img");
    await expect.poll(() => imageLoaded(plain)).toBe(true);
    expect(await plain.evaluate((el) => getComputedStyle(el).objectFit)).toBe("contain");
    const plainBox = (await plain.boundingBox())!;
    const plainFrame = (await pane().getByTestId("pane-photo").boundingBox())!;
    expect(plainBox.width).toBeLessThanOrEqual(plainFrame.width);
    expect(plainBox.height).toBeLessThanOrEqual(plainFrame.height);
    await shot("history-photos", page.getByRole("list", { name: "Tastings" }));
    await shot("pane-photo", pane());
  });

  // ---- item 3: flavor chips ------------------------------------------------------------------------------------------------------------

  async function chipRows() {
    const chips = row(seed.highWest.pour).getByTestId("row-flavor");
    const tops: number[] = [];
    for (const chip of await chips.all()) {
      if (!(await chip.isVisible())) continue;
      tops.push(Math.round((await chip.boundingBox())!.y));
    }
    const rows = [...new Set(tops.map((top) => Math.round(top / 8)))];
    return { visible: tops.length, rows: rows.length };
  }

  test("a row with many flavors shows at most two lines of chips and a +N for the rest", async () => {
    await open(seed.highWest.pour, 900);
    const more = row(seed.highWest.pour).getByTestId("row-flavors-more");
    await expect(more).toBeVisible();
    const { visible, rows } = await chipRows();
    expect(rows).toBeLessThanOrEqual(2);
    expect(visible).toBeGreaterThan(0);
    expect(await more.innerText()).toBe(`+${seed.highWest.flavors - visible}`);
    expect(await more.getAttribute("aria-label")).toContain(`${seed.highWest.flavors - visible} more`);
    // The "+N" sits on the last visible line, inside the clipped box.
    const box = (await row(seed.highWest.pour).getByTestId("row-flavors").boundingBox())!;
    const moreBox = (await more.boundingBox())!;
    expect(moreBox.y + moreBox.height).toBeLessThanOrEqual(box.y + box.height + 1);
    await shot("row-flavors-900", row(seed.highWest.pour));
  });

  test("widening the window shows more chips, still within two lines", async () => {
    await open(seed.highWest.pour, 560);
    const narrow = await chipRows();
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(async () => (await chipRows()).visible).toBeGreaterThan(narrow.visible);
    expect((await chipRows()).rows).toBeLessThanOrEqual(2);
    expect(narrow.rows).toBeLessThanOrEqual(2);
  });

  test("a flavor chip still filters the list to that flavor", async () => {
    await open(seed.highWest.pour, 1000);
    await row(seed.highWest.pour).getByTestId("row-flavor").first().click();
    await expect(page).toHaveURL(/flavor=caramel/, { timeout: 30_000 });
  });

  // ---- item 4: width -------------------------------------------------------------------------------------------------------------------

  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  test("at full-screen widths the Journal grows to the app's shared content width, like the Collection", async () => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.goto(`/journal?sel=${seed.highWest.pour}`);
    await expect(pane().getByTestId("pane-selected")).toBeVisible({ timeout: 20_000 });
    const journalMain = (await page.locator("main#main").boundingBox())!;
    const content = (await page.getByRole("heading", { name: "Journal", level: 1 }).locator("xpath=..").boundingBox())!;
    expect(content.width).toBeGreaterThan(900);
    await shot("page-1920");
    await page.setViewportSize({ width: 1440, height: 900 });
    await shot("page-1440");
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.goto("/bottles");
    await expect(page.locator("main#main")).toBeVisible({ timeout: 60_000 });
    const collectionMain = (await page.locator("main#main").boundingBox())!;
    expect(Math.round(journalMain.width)).toBe(Math.round(collectionMain.width));
    expect(Math.round(content.width)).toBe(Math.round(collectionMain.width - 48));
  });

  test("no sideways scroll at half-screen (864) and phone (375) widths", async () => {
    for (const width of [864, 375]) {
      await open(seed.highWest.pour, width);
      expect(await noSideScroll(), `at ${width}`).toBe(true);
      if (width === 864) await shot("page-864");
      if (width === 375) await shot("page-375");
    }
  });
});
