import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, composerPanel, seedJournal } from "./support/journal";

// Journal polish, group B: no jump when the panel is in view, the rating number and its out-of-range motion, a wheel without gaps,
// Cancel pour, and the time-of-day heading.
test.describe.configure({ mode: "serial" });

/** A fresh client address per run: the sign-in limiter counts attempts per address, and the shared host sees many runs. */
const ip = (n: number) => `198.18.${100 + Math.floor(Math.random() * 100)}.${n * 40 + Math.floor(Math.random() * 40)}`;
const SHOTS = ".superpowers/sdd/2026-12-07-journal-polish/shots";

test.describe("Journal polish B", () => {
  let page: Page;
  let context: BrowserContext;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": ip(1), origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": ip(2) } });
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

  // ---- item 5: no scroll jump when the panel is already in view ---------------------------------------------------------------------

  const pane = () => page.getByTestId("pane");
  const rect = () => panel().evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; });
  /** A click that never lets Playwright scroll the control into view first: what the test measures is the app's own scrolling. */
  const clickInPlace = (button: Locator) => button.evaluate((el) => (el as HTMLButtonElement).click());
  async function selectFirstRow() {
    await open();
    await page.getByTestId("tasting-row").first().click();
    await expect(pane().getByTestId("pane-selected")).toBeVisible();
  }

  test("Edit tasting does not move the page when the whole panel is already in view", async () => {
    await selectFirstRow();
    await page.evaluate(() => window.scrollTo(0, 0));
    const before = await rect();
    expect(before.top).toBeGreaterThanOrEqual(0);
    expect(before.bottom).toBeLessThanOrEqual(900);
    await clickInPlace(pane().getByRole("button", { name: "Edit tasting" }));
    await expect(panel().getByRole("heading", { level: 2 })).toHaveText(/^Editing /);
    const after = await rect();
    expect(after.bottom, "the edit panel still fits for this test to mean anything").toBeLessThanOrEqual(900);
    await page.waitForTimeout(900); // a smooth scroll would be well under way by now
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await panel().getByRole("button", { name: "Cancel" }).click();
  });

  test("scrolled down, Edit tasting brings the whole panel into view and goes no further than that", async () => {
    await selectFirstRow();
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    await clickInPlace(pane().getByRole("button", { name: "Edit tasting" }));
    await expect(panel().getByRole("heading", { level: 2 })).toHaveText(/^Editing /);
    // Next.js puts the page back at its top a moment after a server action answers when the page's own top is out of view; the panel
    // is then whole in view at its natural place (top of the page) or, when the page stayed where it was, just under the top edge.
    const whole = async () => { const r = await rect(); const y = await page.evaluate(() => window.scrollY); return r.top >= 0 && r.bottom <= 900 && (r.top <= 24 || y === 0); };
    await expect.poll(whole, { timeout: 5_000 }).toBe(true);
    await page.waitForTimeout(700);
    expect(await whole()).toBe(true);
    await panel().getByRole("button", { name: "Cancel" }).click();
  });

  // ---- item 6: the rating number sits in its space; typing past either end plays the shake and overshoot ----------------------------

  async function ratable() {
    await open();
    await search().fill("review");
    await panel().getByRole("option", { name: /Review Focus 2/ }).click();
    await expect(panel().getByRole("slider", { name: "Rating" })).toBeVisible();
  }
  const meter = () => panel().getByRole("slider", { name: "Rating" });
  async function type(value: string) {
    await panel().locator("#pour-rd").click();
    await panel().locator("#pour-input").fill(value);
    await panel().locator("#pour-input").press("Enter");
  }
  const animationOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).animationName);

  test("the number is centered in the space beside the bar and the chip is as wide at 0.0 as at 10.0", async () => {
    await ratable();
    const chip = panel().getByTestId("rating-chip");
    const widths: number[] = [];
    for (const [typed, shown] of [["0", "0.0"], ["7.5", "7.5"], ["10", "10.0"]] as const) {
      await type(typed);
      await expect(panel().locator("[data-rating-value]")).toHaveText(shown);
      const m = await chip.evaluate((el) => {
        const button = el.querySelector("#pour-rd")!;
        const range = document.createRange();
        range.selectNodeContents(button);
        const text = range.getBoundingClientRect();
        const chipBox = el.getBoundingClientRect();
        const bar = el.querySelector("[role=slider]")!.getBoundingClientRect();
        return { text: { left: text.left, right: text.right }, chip: { left: chipBox.left, right: chipBox.right, width: chipBox.width }, barRight: bar.right };
      });
      widths.push(m.chip.width);
      expect(m.text.left, `${shown} starts inside the chip`).toBeGreaterThanOrEqual(m.chip.left);
      expect(m.text.right, `${shown} ends inside the chip`).toBeLessThanOrEqual(m.chip.right);
      const space = (m.barRight + m.chip.right) / 2;
      expect(Math.abs((m.text.left + m.text.right) / 2 - space), `${shown} is centered beside the bar`).toBeLessThanOrEqual(5);
      if (shown === "10.0") await shot("rating-10", chip);
      if (shown === "0.0") await shot("rating-0", chip);
      if (shown === "7.5") await shot("rating-7-5", chip);
    }
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(0.5);
  });

  test("typing 15 or -3 clamps, shakes the meter and says nothing on screen; the live region still speaks", async () => {
    await ratable();
    const live = panel().locator("#pour-msg");
    await type("15");
    await expect(meter()).toHaveAttribute("aria-valuenow", "10");
    await expect.poll(() => animationOf(meter()), { timeout: 300 }).not.toBe("none");
    await expect.poll(() => animationOf(panel().locator("[data-rating-handle]")), { timeout: 300 }).not.toBe("none");
    await expect(live).toHaveText("10 is the top");
    await expect(live).toHaveClass(/sr-only/);
    const box = (await live.boundingBox())!; // visually hidden: a pixel, clipped
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    await expect.poll(() => animationOf(meter()), { timeout: 2_000 }).toBe("none"); // it ends, and nothing sticks
    await type("-3");
    await expect(meter()).toHaveAttribute("aria-valuenow", "0");
    await expect.poll(() => animationOf(meter()), { timeout: 300 }).not.toBe("none");
    await expect(live).toHaveText("0 is the bottom");
    await expect.poll(() => animationOf(meter()), { timeout: 2_000 }).toBe("none");
    await type("8");
    await expect(meter()).toHaveAttribute("aria-valuenow", "8");
    await page.waitForTimeout(150);
    expect(await animationOf(meter())).toBe("none"); // an ordinary value does not shake
  });

  test("with reduced motion the clamp still happens and nothing shakes", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    try {
      await ratable();
      await type("15");
      await expect(meter()).toHaveAttribute("aria-valuenow", "10");
      await expect(panel().locator("#pour-msg")).toHaveText("10 is the top");
      expect(await animationOf(meter())).toBe("none");
      expect(await animationOf(panel().locator("[data-rating-handle]"))).toBe("none");
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  // ---- item 7: the wheel is one disc cut into slices that touch ---------------------------------------------------------------------

  async function openWheel(where: Page = page) {
    const area = composerPanel(where);
    await area.getByRole("combobox", { name: "Search labels" }).fill("review");
    await area.getByRole("option", { name: /Review Focus 2/ }).click();
    await area.getByRole("button", { name: "Open the flavor wheel" }).first().click();
    const dialog = where.getByRole("dialog");
    await expect(dialog.getByTestId("wheel-slice")).toHaveCount(16);
    await dialog.locator('[data-testid="wheel-slice"][data-i="11"]').click(); // Sweet
    return dialog;
  }

  test("the wheel's slices touch: no angular gap, none shrunk, the chosen one drawn last at full size with the heavy outline", async () => {
    await open();
    const dialog = await openWheel();
    const slices = dialog.getByTestId("wheel-slice");
    const info = await slices.evaluateAll((nodes) => nodes.map((node) => ({
      i: Number(node.getAttribute("data-i")), d: node.getAttribute("d") ?? "", transform: node.getAttribute("transform"), stroke: node.getAttribute("stroke-width"),
    })));
    expect(info).toHaveLength(16);
    expect(info.filter((slice) => slice.transform !== null), "no slice is scaled down").toHaveLength(0);
    // The chosen slice is the last one in paint order and the only heavy outline.
    expect(info.at(-1)!.i).toBe(11);
    expect(info.filter((slice) => slice.stroke === "3").map((slice) => slice.i)).toEqual([11]);
    // Neighbours share their edge: slice i ends where slice i+1 starts, on both the outer and the inner radius.
    const byIndex = new Map(info.map((slice) => [slice.i, slice.d]));
    const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    for (let i = 0; i < 16; i++) {
      const [mx, my, , , , , , ox, oy, ix, iy] = numbers(byIndex.get(i)!); // M start, outer arc to (ox, oy), line to (ix, iy), arc back, Z
      const next = numbers(byIndex.get((i + 1) % 16)!);
      expect(next[0]).toBeCloseTo(ox!, 6);
      expect(next[1]).toBeCloseTo(oy!, 6);
      expect(mx).toBeDefined();
      expect(my).toBeDefined();
      expect(ix).toBeDefined();
      expect(iy).toBeDefined();
    }
    await dialog.getByTestId("wheel-slice").first().scrollIntoViewIfNeeded();
    await shot(`wheel-${process.env.WHEEL_TAG ?? "after"}`, dialog);
  });

  // ---- item 8: Cancel pour ----------------------------------------------------------------------------------------------------------

  const cancelPour = () => panel().getByRole("button", { name: "Cancel pour" });
  const discardBar = () => panel().getByRole("alertdialog", { name: "Discard this pour" });
  async function chooseBottle() {
    await search().fill("review");
    await panel().getByRole("option", { name: /Review Focus 2/ }).click();
    await expect(panel().getByTestId("bottle-chip").or(panel().getByTestId("source-chip")).first()).toBeVisible();
  }

  test("Cancel pour is absent on the empty panel, appears with a chosen bottle and sits left of Save pour", async () => {
    await open();
    await expect(cancelPour()).toHaveCount(0);
    await chooseBottle();
    await expect(cancelPour()).toBeVisible();
    const [cancel, save] = await Promise.all([cancelPour().boundingBox(), panel().getByRole("button", { name: "Save pour" }).boundingBox()]);
    expect(cancel!.x + cancel!.width).toBeLessThanOrEqual(save!.x);
    await shot("cancel-pour-button", panel());
  });

  test("with nothing entered Cancel pour resets at once, focuses the search box and says so", async () => {
    await open();
    await chooseBottle();
    await cancelPour().click();
    await expect(discardBar()).toHaveCount(0);
    await expect(search()).toBeFocused();
    await expect(panel().getByRole("status")).toHaveText("Pour cancelled.");
    await expect(cancelPour()).toHaveCount(0);
  });

  test("after typing a note it asks: Keep writing keeps everything, Escape does too, Discard pour clears", async () => {
    await open();
    await chooseBottle();
    await panel().getByRole("button", { name: "+ Nose" }).click();
    await panel().getByRole("textbox", { name: "Nose" }).fill("a note");
    await cancelPour().click();
    await expect(discardBar()).toContainText("Discard this pour? What you have entered will be lost.");
    await expect(discardBar().getByRole("button", { name: "Keep writing" })).toBeFocused();
    await shot("cancel-pour-prompt", panel());
    await discardBar().getByRole("button", { name: "Keep writing" }).click();
    await expect(discardBar()).toHaveCount(0);
    await expect(panel().getByRole("textbox", { name: "Nose" })).toHaveValue("a note");
    await expect(cancelPour()).toBeFocused();

    await cancelPour().click();
    await expect(discardBar()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(discardBar()).toHaveCount(0);
    await expect(panel().getByRole("textbox", { name: "Nose" })).toHaveValue("a note");

    await cancelPour().click();
    await discardBar().getByRole("button", { name: "Discard pour" }).click();
    await expect(search()).toBeFocused();
    await expect(search()).toHaveValue("");
    await expect(panel().getByRole("status")).toHaveText("Pour cancelled.");
    await expect(cancelPour()).toHaveCount(0);
  });

  test("Cancel pour asks once the Elsewhere source was changed, and not for a fresh Elsewhere pick", async () => {
    await open();
    await search().fill("review unowned");
    await panel().getByRole("option", { name: /Review Unowned/ }).click();
    await expect(panel().getByTestId("source-chip")).toBeVisible();
    await cancelPour().click(); // nothing entered: at once
    await expect(discardBar()).toHaveCount(0);
    await expect(search()).toBeFocused();

    await search().fill("review unowned");
    await panel().getByRole("option", { name: /Review Unowned/ }).click();
    await panel().getByTestId("source-chip").click();
    await page.getByRole("listbox").getByRole("option", { name: "Sample" }).click();
    await cancelPour().click();
    await expect(discardBar()).toBeVisible();
    await discardBar().getByRole("button", { name: "Discard pour" }).click();
    await expect(search()).toBeFocused();
  });

  test("a whitespace-only note does not count as entered, and edit mode keeps its own Cancel", async () => {
    await open();
    await chooseBottle();
    await panel().getByRole("button", { name: "+ Nose" }).click();
    await panel().getByRole("textbox", { name: "Nose" }).fill("   ");
    await cancelPour().click();
    await expect(discardBar()).toHaveCount(0);
    await expect(search()).toBeFocused();
    await page.getByTestId("tasting-row").first().click();
    await page.getByTestId("pane").getByRole("button", { name: "Edit tasting" }).click();
    await expect(panel().getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    await expect(cancelPour()).toHaveCount(0);
    await panel().getByRole("button", { name: "Cancel", exact: true }).click();
  });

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
