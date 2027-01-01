import { expect, test, type Page } from "@playwright/test";
import { openNewLabelForm } from "./support/new-label";
import { ADMIN, MEMBER, signIn, signOut } from "./support/auth";
import { removeBulkStyleLabels, removeStyleLabels, seedBulkStyleLabels, seedStyleLabels } from "./support/style-seed";
import { resetDatabase } from "./support/db";

const stamp = () => Math.random().toString(36).slice(2, 8);

const EXISTING_OPTION = '[cmdk-item]:not([data-value="__create__"])';

async function pick(page: Page, comboboxLabel: string, search: string, optionLabel?: string) {
  const target = optionLabel ?? search;
  await page.getByRole("combobox", { name: comboboxLabel }).click();
  await page.locator("[cmdk-input]").fill(search);
  await page.locator(EXISTING_OPTION).filter({ has: page.getByText(target, { exact: true }) }).first().click();
}

// Specs create real rows; start each file from the seeded baseline.
test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the grid shows the collection with a readable fill gauge", async ({ page }) => {
  await page.goto("/bottles");
  await expect(page.getByRole("heading", { name: "Collection", level: 1 })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
  // The read-only gauge in the grid is an image with its level in the name.
  await expect(page.getByRole("img", { name: /Double Oak Spirit fill: / })).toBeVisible();
});

/** The M4 acceptance criterion. */
test("filtering by a distillery finds the blends it contributed to", async ({ page }) => {
  const soloName = `Finger Lakes Solo ${stamp()}`;

  // A second expression made by Finger Lakes alone. The seeded Pursuit bottle
  // is a blend of Bardstown, Tennessee Distilling and Finger Lakes.
  await openNewLabelForm(page);
  await pick(page, "Brand", "Pursuit Spirits");
  await pick(page, "Category", "Bourbon");
  await page.getByLabel("Label Name").fill(soloName);
  await page.getByLabel("Proof", { exact: true }).fill("92");
  await pick(page, "Add distilleries", "Finger Lakes", "Finger Lakes Distilling");
  await page.getByRole("button", { name: "Create Label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/\d+$/);

  await page.goto("/bottles/new");
  await pick(page, "Label", soloName, `Pursuit Spirits ${soloName}`);
  await page.getByRole("button", { name: "Add bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+$/);

  await page.goto("/bottles");
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: soloName, exact: true })).toBeVisible();

  // Bardstown only made the blend.
  await page.getByRole("button", { name: "Filter by distillery" }).click();
  await page.getByRole("button", { name: /Bardstown Bourbon Company/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: soloName, exact: true })).toHaveCount(0);

  // Finger Lakes made one alone AND contributed to the blend: both appear.
  await page.goto("/bottles");
  await page.getByRole("button", { name: "Filter by distillery" }).click();
  await page.getByRole("button", { name: /Finger Lakes Distilling/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: soloName, exact: true })).toBeVisible();
});

test("filter state survives a reload, so a view can be bookmarked", async ({ page }) => {
  await page.goto("/bottles");
  await page.getByRole("button", { name: "Filter by distillery" }).click();
  await page.getByRole("button", { name: /Bardstown Bourbon Company/ }).click();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL(/distillery=\d+/);
  const url = page.url();

  await page.reload();
  await expect(page.getByRole("button", { name: "Filter by distillery" })).toContainText("1");
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
  expect(page.url()).toBe(url);
});

test("a category filter includes the categories beneath it", async ({ page }) => {
  // The seeded bottle is a Bourbon, which sits under American Whiskey.
  // Filtering by American Whiskey has to find it.
  await page.goto("/bottles");
  await page.getByRole("button", { name: "Filter by category" }).click();
  await page.getByRole("button", { name: /^American Whiskey/ }).first().click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
});

test("range filters narrow and clear", async ({ page }) => {
  await page.goto("/bottles");

  await page.getByRole("button", { name: "Filter by proof" }).click();
  await page.getByLabel("Min", { exact: true }).fill("120");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Nothing matches those filters")).toBeVisible();

  await page.getByRole("button", { name: /Clear \d+ filter/ }).click();
  await expect(page.getByRole("cell", { name: "Double Oak Spirit", exact: true })).toBeVisible();
});

test("columns can be hidden and the choice is in the URL", async ({ page }) => {
  await page.goto("/bottles");
  await expect(page.getByRole("columnheader", { name: /MSRP/ })).toBeVisible();

  await page.getByRole("button", { name: "Columns" }).click();
  // The checkbox is driven by the URL, so assert the outcome rather than the
  // control's own state, which only catches up once the navigation lands.
  await page.getByRole("checkbox", { name: "MSRP" }).click();
  await page.keyboard.press("Escape");

  await expect(page.getByRole("columnheader", { name: /MSRP/ })).toHaveCount(0);
  await expect(page).toHaveURL(/hide=msrp/);
});

test("switches to the gallery and back", async ({ page }) => {
  await page.goto("/bottles");
  await page.getByRole("button", { name: "Gallery" }).click();
  await expect(page).toHaveURL(/view=gallery/);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Double Oak Spirit/ })).toBeVisible();

  await page.getByRole("button", { name: "Table" }).click();
  await expect(page.getByRole("table")).toBeVisible();
});

test("sorting is server-side and reflected in the URL", async ({ page }) => {
  await page.goto("/bottles");
  await page.getByRole("button", { name: "Sort by Proof" }).click();
  await expect(page).toHaveURL(/sort=proof/);
  await page.getByRole("button", { name: "Sort by Proof" }).click();
  await expect(page).toHaveURL(/dir=asc/);
});

test("a hand-picked group's id in the URL shows only its bottles, and an id that is not yours shows none", async ({ page }) => {
  await page.goto("/groups/new");
  await page.getByLabel("Name").fill("Shelf one");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page).toHaveURL(/\/groups\/\d+/);
  const groupId = new URL(page.url()).pathname.match(/\/groups\/(\d+)/)![1];
  const bottle = page.getByRole("link", { name: "Double Oak Spirit", exact: true });
  // A page that crashed would also show no bottle, so each "none" below also needs the Collection to have rendered.
  const collection = page.getByRole("heading", { name: "Collection", level: 1 });

  // An empty group shows nothing.
  await page.goto(`/bottles?group=${groupId}`);
  await expect(collection).toBeVisible();
  await expect(bottle).toHaveCount(0);

  // Put the seeded bottle in it, from the bottle's own page.
  await page.goto("/bottles");
  await bottle.click();
  await page.getByRole("button", { name: "Add to group" }).click();
  await page.getByText("Shelf one").click();
  await expect(page.getByRole("link", { name: "Shelf one" })).toBeVisible();

  await page.goto(`/bottles?group=${groupId}`);
  await expect(bottle).toBeVisible();

  // A group id that does not exist for this account matches nothing.
  await page.goto("/bottles?group=999999");
  await expect(collection).toBeVisible();
  await expect(bottle).toHaveCount(0);

  // An id too big for the database is read as "no group" (the plain Collection), not a server error.
  await page.goto("/bottles?group=9999999999");
  await expect(collection).toBeVisible();
  await expect(bottle).toBeVisible();
});

test("another account's real group id shows none of your bottles and no error", async ({ page }) => {
  // The member makes a group; the admin (who owns the seeded bottle) then asks for it by id.
  await signOut(page);
  await signIn(page, MEMBER.username);
  await page.goto("/groups/new");
  await page.getByLabel("Name").fill("Member shelf");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page).toHaveURL(/\/groups\/\d+/);
  const theirGroup = new URL(page.url()).pathname.match(/\/groups\/(\d+)/)![1];

  await signOut(page);
  await signIn(page);
  await page.goto(`/bottles?group=${theirGroup}`);
  await expect(page.getByRole("heading", { name: "Collection", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Double Oak Spirit", exact: true })).toHaveCount(0);
});

// ---- Mashbill Style filter ----

test.describe("Mashbill Style filter", () => {
  test.beforeAll(async () => {
    await seedStyleLabels(ADMIN.username);
  });
  test.afterAll(removeStyleLabels);

  const cell = (page: Page, name: string) => page.getByRole("cell", { name, exact: true });
  const style = (page: Page, name: string) => page.getByRole("checkbox", { name, exact: true });
  const trigger = (page: Page) => page.getByRole("button", { name: "Filter by mashbill style" });
  const popover = (page: Page) => page.locator("[data-slot=popover-content]");
  const openStyle = async (page: Page) => {
    await trigger(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
  };
  /** Which rows are ticked (aria-checked) and which show a visible icon, in list order. */
  const states = (page: Page) =>
    page.getByRole("group", { name: "Mashbill style" }).getByRole("checkbox").evaluateAll((els) =>
      els.map((el) => ({ name: el.getAttribute("aria-checked"), icon: el.querySelector("svg")!.getAttribute("class")!.includes("opacity-100") ? el.querySelector("svg")!.getAttribute("class")!.match(/lucide-(\w+)/)![1] : "blank" })),
    );

  test("ticking a family narrows the bottles; unticking and reticking a style keeps the family mixed until it is picked whole", async ({ page }) => {
    await page.goto("/bottles");
    await expect(cell(page, "Sty Rye High")).toBeVisible();
    await openStyle(page);
    // After Mashbill, with the other filter buttons, and no counts in the list or in the names.
    const names = await page.locator("#filter-row > button").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    expect(names.indexOf("Filter by mashbill style")).toBe(names.indexOf("Filter by mashbill") + 1);
    await expect(style(page, "Wheated Bourbon")).toHaveText("Wheated Bourbon");
    await expect(style(page, "Wheated Bourbon · Medium wheat")).toHaveText("Wheated Bourbon · Medium wheat");

    await style(page, "Wheated Bourbon").click();
    await expect(page).toHaveURL(/style=wheated-bourbon(&|$)/);
    for (const shown of ["Sty Wheat Trad", "Sty Wheat Med", "Sty Wheat Plain", "Sty Blend"]) await expect(cell(page, shown)).toBeVisible();
    for (const hidden of ["Sty Rye High", "Sty Ryebourbon", "Sty Four", "Sty Unknown"]) await expect(cell(page, hidden)).toHaveCount(0);
    await expect(trigger(page)).toContainText("1");
    await expect(style(page, "Wheated Bourbon · Medium wheat")).toHaveAttribute("aria-checked", "true");

    await style(page, "Wheated Bourbon · Medium wheat").click();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Ftraditional-wheat%2Cwheated-bourbon%2Fnone/);
    await expect(cell(page, "Sty Wheat Med")).toHaveCount(0);
    for (const shown of ["Sty Wheat Trad", "Sty Wheat Plain", "Sty Blend"]) await expect(cell(page, shown)).toBeVisible();
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "mixed");
    await expect(style(page, "Wheated Bourbon · Medium wheat")).toHaveAttribute("aria-checked", "false");
    await expect(style(page, "Wheated Bourbon · No style")).toHaveAttribute("aria-checked", "true");

    // Tick it again: every style is picked on its own, which is not the family.
    await style(page, "Wheated Bourbon · Medium wheat").click();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Ftraditional-wheat%2Cwheated-bourbon%2Fmedium-wheat%2Cwheated-bourbon%2Fnone/);
    await expect(trigger(page)).toContainText("3");
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "mixed");
    expect((await states(page)).slice(4, 8)).toEqual([{ name: "mixed", icon: "minus" }, { name: "true", icon: "check" }, { name: "true", icon: "check" }, { name: "true", icon: "check" }]);
    await expect(cell(page, "Sty Wheat Med")).toBeVisible();

    // One click on the mixed family picks the whole family.
    await style(page, "Wheated Bourbon").click();
    await expect(page).toHaveURL(/style=wheated-bourbon(&|$)/);
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(trigger(page)).toContainText("1");

    // Back restores the view before it.
    await page.goBack();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Ftraditional-wheat%2Cwheated-bourbon%2Fmedium-wheat%2Cwheated-bourbon%2Fnone/);
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "mixed");
  });

  test("Clear filters clears it, and a smart group saved from it opens on the same bottles", async ({ page }) => {
    await page.goto("/bottles?style=wheated-bourbon%2Ftraditional-wheat%2Crye-whiskey");
    for (const shown of ["Sty Wheat Trad", "Sty Rye High", "Sty Rye Barely", "Sty Blend"]) await expect(cell(page, shown)).toBeVisible();
    for (const hidden of ["Sty Wheat Med", "Sty Wheat Plain", "Sty Ryebourbon", "Sty Four", "Sty Unknown"]) await expect(cell(page, hidden)).toHaveCount(0);

    await page.getByRole("button", { name: "Save as smart group" }).click();
    await page.getByLabel("Name").fill("Style group");
    await page.getByRole("button", { name: "Save group" }).click();
    await expect(page).toHaveURL(/\/groups\/\d+$/);
    for (const shown of ["Sty Wheat Trad", "Sty Rye High", "Sty Rye Barely", "Sty Blend"]) await expect(page.getByText(shown, { exact: true }).first()).toBeVisible();
    for (const hidden of ["Sty Wheat Med", "Sty Wheat Plain", "Sty Ryebourbon", "Sty Four", "Sty Unknown"]) await expect(page.getByText(hidden, { exact: true })).toHaveCount(0);

    await page.goto("/bottles?style=unknown");
    await expect(cell(page, "Sty Unknown")).toBeVisible();
    await expect(cell(page, "Sty Four")).toHaveCount(0);
    await page.getByRole("button", { name: /^Clear \d+ filters?$/ }).click();
    await expect(page).not.toHaveURL(/style=/);
    await expect(cell(page, "Sty Four")).toBeVisible();
  });

  test("two quick picks while the first navigation is still pending both land, and Clear and Back leave the list matching the URL", async ({ page }) => {
    await page.goto("/bottles");
    await openStyle(page);
    // Hold every navigation back, so the second click comes before the page has re-rendered from the first.
    await page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await style(page, "Wheated Bourbon").click();
    await style(page, "Rye Whiskey").click();
    // At once, before any response: both are ticked.
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(style(page, "Rye Whiskey")).toHaveAttribute("aria-checked", "true");
    await expect(page).toHaveURL(/style=rye-whiskey%2Cwheated-bourbon$/, { timeout: 15_000 });
    await expect(cell(page, "Sty Four")).toHaveCount(0);
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(style(page, "Rye Whiskey")).toHaveAttribute("aria-checked", "true");
    await expect(trigger(page)).toContainText("2");

    // Back leaves the style out of the URL; the list follows it.
    await page.goBack();
    await expect(page).not.toHaveURL(/style=/, { timeout: 15_000 });
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "false");
    await expect(style(page, "Rye Whiskey")).toHaveAttribute("aria-checked", "false");

    // Clear filters empties the list's ticks.
    await page.goForward();
    await expect(page).toHaveURL(/style=rye-whiskey%2Cwheated-bourbon$/, { timeout: 15_000 });
    await page.getByRole("button", { name: /^Clear \d+ filters?$/ }).click();
    await expect(page).not.toHaveURL(/style=/, { timeout: 15_000 });
    await openStyle(page);
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "false");
    await expect(style(page, "Rye Whiskey")).toHaveAttribute("aria-checked", "false");
  });

  test("a style and then a Category picked before the first navigation commits are both kept, in the URL and ticked", async ({ page }) => {
    await page.goto("/bottles");
    await openStyle(page);
    await page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    await style(page, "Rye Whiskey").click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Filter by category" }).click();
    await page.getByRole("button", { name: /^American Whiskey/ }).first().click();
    await expect(page.getByRole("button", { name: /^American Whiskey/ }).first()).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/(?=.*style=rye-whiskey)(?=.*category=\d+)/, { timeout: 20_000 });
    await page.unroute(/_rsc=/);
    await page.keyboard.press("Escape");
    await expect(cell(page, "Sty Rye High")).toBeVisible();
    await expect(cell(page, "Sty Four")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Filter by category" })).toContainText("1");
    await openStyle(page);
    await expect(style(page, "Rye Whiskey")).toHaveAttribute("aria-checked", "true");
  });

  test("a search typed right after a style pick keeps the style, keeps what was typed, and is sent once", async ({ page }) => {
    await page.goto("/bottles");
    await openStyle(page);
    let searches = 0;
    await page.route(/_rsc=/, async (route) => {
      if (/[?&]q=/.test(route.request().url())) searches += 1;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await style(page, "Rye Whiskey").click();
    await page.keyboard.press("Escape");
    const box = page.getByRole("textbox", { name: "Search bottles" });
    await box.fill("Sty Rye ");
    await expect(page).toHaveURL(/(?=.*style=rye-whiskey)(?=.*q=Sty\+Rye)/, { timeout: 20_000 });
    await expect(box).toHaveValue("Sty Rye ");
    await page.waitForTimeout(1500);
    await expect(cell(page, "Sty Rye High")).toBeVisible();
    expect(searches).toBe(1);
  });

  test.describe("with more matching bottles than a page", () => {
    test.beforeAll(async () => {
      await seedBulkStyleLabels(ADMIN.username);
    });
    test.afterAll(removeBulkStyleLabels);

    test("picking a style from page two goes to page one, and the pager keeps the style", async ({ page }) => {
      await page.goto("/bottles?size=25&page=2");
      await expect(page.getByText(/^26–50 of \d+$/)).toBeVisible();
      await openStyle(page);
      await style(page, "Four Grain Bourbon").click();
      await expect(page).toHaveURL(/style=four-grain-bourbon/);
      await expect(page).not.toHaveURL(/page=/);
      await expect(page.getByText("1–25 of 61")).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Next page" }).click();
      await expect(page).toHaveURL(/(?=.*style=four-grain-bourbon)(?=.*page=2)/);
      await expect(page.getByText("26–50 of 61")).toBeVisible();
      await page.getByRole("button", { name: "Next page" }).click();
      await expect(page.getByText("51–61 of 61")).toBeVisible();
      await expect(page).toHaveURL(/style=four-grain-bourbon/);
    });
  });

  test("on short and narrow screens the Mashbill Style popover fits the space left and has one scrolling box", async ({ page }) => {
    for (const [width, height] of [[800, 400], [800, 300], [390, 844], [320, 700]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/bottles");
      if (width < 640) await page.getByRole("button", { name: "Filters" }).click();
      await trigger(page).click();
      await expect(popover(page)).toBeVisible();
      const box = (await popover(page).boundingBox())!;
      expect(box.x, `${width}x${height}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${width}x${height}`).toBeLessThanOrEqual(width);
      expect(box.y, `${width}x${height}`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${width}x${height}`).toBeLessThanOrEqual(height);
      const boxes = await popover(page).evaluate((root) =>
        [root, ...root.querySelectorAll("*")].filter((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1).length,
      );
      expect(boxes, `${width}x${height}`).toBeLessThanOrEqual(1);
      if (height <= 400) expect(boxes).toBe(1);
      await page.keyboard.press("Escape");
    }
  });

  test("the closed Mashbill Style button keeps its name and reads the picks out as its description", async ({ page }) => {
    await page.goto("/bottles?style=rye-whiskey%2Cunknown");
    await expect(trigger(page)).toHaveAccessibleName("Filter by mashbill style");
    await expect(trigger(page)).toHaveAccessibleDescription("Selected: Rye Whiskey, Unknown");
    await page.goto("/bottles");
    await expect(trigger(page)).toHaveAccessibleDescription("");
  });

  test("on a phone the whole list stays inside the screen, scrolls under the wheel, and a row below the fold can be used", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/bottles");
    await page.getByRole("button", { name: "Filters" }).click();
    await trigger(page).click();
    const list = page.getByRole("group", { name: "Mashbill style" });
    await expect(list).toBeVisible();
    const box = (await popover(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    // Unknown is the last row: out of sight until the list is scrolled.
    const hidden = async () => {
      const listBox = (await list.boundingBox())!;
      const row = (await style(page, "Unknown").boundingBox())!;
      return row.y + row.height > listBox.y + listBox.height;
    };
    expect(await hidden()).toBe(true);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await page.mouse.move(box.x + box.width / 2, box.y + 60);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await hidden()).toBe(false);
    await style(page, "Unknown").click();
    await expect(page).toHaveURL(/style=unknown/);
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("a row can be reached and toggled from the keyboard", async ({ page }) => {
    await page.goto("/bottles");
    await openStyle(page);
    let focused = "";
    for (let n = 0; n < 20 && !focused.startsWith("Four Grain Bourbon"); n++) {
      await page.keyboard.press("Tab");
      focused = (await page.evaluate(() => document.activeElement?.textContent ?? "")).trim();
    }
    expect(focused).toBe("Four Grain Bourbon");
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/style=four-grain-bourbon$/);
    await expect(style(page, "Four Grain Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(cell(page, "Sty Four")).toBeVisible();
    await expect(cell(page, "Sty Unknown")).toHaveCount(0);
  });
});
