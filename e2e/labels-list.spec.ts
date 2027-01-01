import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { MEMBER, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { removeBulkStyleLabels, removeStyleLabels, seedBulkStyleLabels, seedStyleLabels } from "./support/style-seed";

/**
 * The Labels list (issue #394): grouping and folding, the jump rail, filters, Incomplete and the vintage panel.
 * The member account starts empty after a reset, so its 120 labels are exactly what is seeded here.
 */
test.describe.configure({ timeout: 120_000 });

test.beforeAll(async () => {
  await resetDatabase();
  const url = process.env.DATABASE_URL;
  if (!url || !/\/rickhouse_[a-z0-9_]*(test|tourney|scratch|proto)[a-z0-9_]*$/.test(url)) throw new Error("labels-list.spec needs a scratch database");
  const sql = postgres(url, { max: 1 });
  try {
    const [member] = await sql`select id from users where username = ${MEMBER.username}`;
    const owner = member!.id;
    await sql`insert into brands (owner_id, name, slug) select ${owner}, chr(64 + g) || 'x Brand', 'e2e-lists-' || g from generate_series(1, 12) g`;
    // 12 brands x 10 labels: brands 1-6 bourbon, 7-9 Scotch, 10-12 tequila (every other one without its class, so it is incomplete).
    await sql`
      insert into expressions (owner_id, brand_id, category_id, name, slug, proof, msrp, age_years, photo_path, tequila_class)
      select ${owner}, b.id,
             (select id from categories where slug = case when b.n <= 6 then 'bourbon' when b.n <= 9 then 'single-malt-scotch' else 'tequila' end),
             'Label ' || lpad(((b.n - 1) * 10 + l)::text, 3, '0'), 'e2e-lists-' || b.n || '-' || l,
             80 + (((b.n - 1) * 10 + l) % 50), 20 + ((b.n - 1) * 10 + l), 4,
             case when l = 7 then null else 'x.jpg' end,
             case when b.n >= 10 and l % 2 = 0 then 'blanco' else null end
        from (select id, row_number() over (order by name) n from brands where owner_id = ${owner}) b, generate_series(1, 10) l`;
    const [vintageHeavy] = await sql`update expressions set name = 'Vintage Heavy' where owner_id = ${owner} and slug = 'e2e-lists-1-1' returning id`;
    const heavy = vintageHeavy!.id;
    await sql`insert into expression_releases (expression_id, name, position, notes) select ${heavy}, 'Batch ' || g, g, case when g = 1 then 'First run' else null end from generate_series(1, 9) g`;
  } finally {
    await sql.end();
  }
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, MEMBER.username);
});

const rows = (page: Page) => page.locator('tbody tr[id^="label-"]');
const heading = (page: Page, name: string) => page.locator("tbody th button", { hasText: name });

test("loads grouped by Brand at 50 a page", async ({ page }) => {
  await page.goto("/expressions");
  await expect(page.getByText("Showing 1–50 of 120 labels")).toBeVisible();
  await expect(rows(page)).toHaveCount(50);
  await expect(heading(page, "Ax Brand")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("columnheader", { name: /^Label/ })).toBeVisible();
  for (const h of ["Category", "Details", "Proof", "MSRP", "Own"]) await expect(page.getByRole("columnheader", { name: h })).toBeVisible();
});

test("a heading folds its group by click and by Enter; Collapse All flips to Expand All; folds survive page 2; a rail click unfolds", async ({ page }) => {
  await page.goto("/expressions?size=25");
  await heading(page, "Ax Brand").click();
  await expect(heading(page, "Ax Brand")).toHaveAttribute("aria-expanded", "false");
  await expect(rows(page)).toHaveCount(15);
  await heading(page, "Ax Brand").focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, "Ax Brand")).toHaveAttribute("aria-expanded", "true");

  await page.getByRole("button", { name: "Collapse All" }).click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Expand All" })).toBeVisible();

  // Page 1 holds A, B and half of C; C continues on page 2 and stays folded there.
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "2", exact: true }).click();
  await expect(page.getByText("Showing 26–50 of 120 labels")).toBeVisible();
  await expect(heading(page, "Cx Brand")).toContainText("continued");
  await expect(heading(page, "Cx Brand")).toHaveAttribute("aria-expanded", "false");
  // Only the groups folded on page 1 stay folded; D and E arrive open, so their 20 rows show and C's do not.
  await expect(rows(page)).toHaveCount(20);

  // A rail jump opens the group it lands in.
  await heading(page, "Dx Brand").click();
  await expect(heading(page, "Dx Brand")).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("navigation", { name: "Jump by Brand" }).getByRole("link", { name: "D", exact: true }).click();
  await expect(heading(page, "Dx Brand")).toHaveAttribute("aria-expanded", "true");
  await expect(rows(page).first()).toBeVisible();
});

test("the rail letter lands on a row of that brand", async ({ page }) => {
  await page.goto("/expressions");
  await page.getByRole("navigation", { name: "Jump by Brand" }).getByRole("link", { name: "E", exact: true }).click();
  await expect(heading(page, "Ex Brand")).toBeInViewport();
  await expect(page.locator("tbody tr.label-flash")).toHaveCount(1);
});

for (const dir of ["asc", "desc"] as const) {
  test(`Proof sort (${dir}) shows ticks that land on the right value`, async ({ page }) => {
    await page.goto(`/expressions?group=none&sort=proof${dir === "desc" ? "&dir=desc" : ""}&size=250`);
    const rail = page.getByRole("navigation", { name: "Jump by Proof" });
    await expect(rail).toBeVisible();
    const ticks = rail.getByRole("link");
    expect(await ticks.count()).toBeGreaterThan(2);
    await ticks.nth(2).click();
    const landed = page.locator("tbody tr.label-flash");
    await expect(landed).toHaveCount(1);
    const tick = Number((await ticks.nth(2).textContent())!);
    const proofOf = async (locator: ReturnType<Page["locator"]>) => Number((await locator.locator("td").nth(3).textContent())!.split("–")[0]);
    const value = await proofOf(landed);
    if (dir === "asc") {
      expect(value).toBeGreaterThanOrEqual(tick);
      const before = landed.locator("xpath=preceding-sibling::tr[1]");
      if (await before.count()) expect(await proofOf(before)).toBeLessThan(tick);
    } else {
      expect(value).toBeLessThanOrEqual(tick);
      const before = landed.locator("xpath=preceding-sibling::tr[1]");
      if (await before.count()) expect(await proofOf(before)).toBeGreaterThan(tick);
    }
  });
}

test("Details, Category and Own sorts show no rail", async ({ page }) => {
  for (const sort of ["details", "category", "bottles"]) {
    await page.goto(`/expressions?group=none&sort=${sort}`);
    await expect(rows(page).first()).toBeVisible();
    await expect(page.locator('nav[aria-label^="Jump by"]')).toHaveCount(0);
  }
  await page.goto("/expressions?group=category");
  await expect(page.locator('nav[aria-label^="Jump by"]')).toHaveCount(0);
});

test("the Category chip filters, names the choice, closes on Esc with focus back, and clears", async ({ page }) => {
  await page.goto("/expressions");
  const chip = page.getByRole("button", { name: "Filter by category" });
  await chip.click();
  const dialog = page.getByRole("dialog", { name: "Category filter" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("checkbox", { name: /Tequila/ }).click();
  await expect(page).toHaveURL(/category=\d+/);
  await expect(chip).toContainText("Category · Tequila");
  await expect(page.getByText("Showing 1–30 of 30 labels")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(chip).toBeFocused();
  await chip.click();
  await page.getByRole("dialog", { name: "Category filter" }).getByRole("button", { name: "Clear" }).click();
  await expect(page).not.toHaveURL(/category=/);
  await expect(page.getByText("Showing 1–50 of 120 labels")).toBeVisible();
});

test("Incomplete keeps the same columns and adds the Missing pill", async ({ page }) => {
  await page.goto("/expressions");
  const before = await page.getByRole("columnheader").allTextContents();
  await expect(page.getByText(/^Missing \d/)).toHaveCount(0);
  await page.getByRole("button", { name: "Filter by incomplete" }).click();
  await page.getByRole("dialog", { name: "Incomplete filter" }).getByRole("checkbox", { name: /Any Missing Detail/ }).click();
  await expect(page).toHaveURL(/inc=any/);
  await expect(page.getByRole("button", { name: "Filter by incomplete" })).toContainText("Incomplete · Any");
  await page.keyboard.press("Escape");
  expect(await page.getByRole("columnheader").allTextContents()).toEqual(before);
  const pill = page.locator("tbody button", { hasText: /^Missing \d/ }).first();
  await expect(pill).toHaveAttribute("aria-expanded", "false");
  await pill.click();
  await expect(pill).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(/^Missing: /)).toBeVisible();
  await expect(page.getByRole("link", { name: "Add Them" }).first()).toBeVisible();
});

test("9 Vintages opens the warm panel with four rows and 5 more", async ({ page }) => {
  await page.goto("/expressions?q=Vintage+Heavy");
  const pill = page.getByRole("button", { name: /9 Vintages/ });
  await expect(pill).toHaveAttribute("aria-expanded", "false");
  await pill.click();
  await expect(page.getByText("Vintages · 9")).toBeVisible();
  for (const n of [1, 2, 3, 4]) await expect(page.getByText(`Batch ${n}`, { exact: true })).toBeVisible();
  await expect(page.getByText("Batch 5", { exact: true })).toHaveCount(0);
  await expect(page.getByText("5 More Vintages")).toBeVisible();
  await expect(page.getByText("First run")).toBeVisible();
  const background = await page.getByText("Vintages · 9").locator("xpath=..").evaluate((el) => getComputedStyle(el.parentElement!).backgroundColor);
  expect(background).toBe("rgb(245, 235, 210)");
});

test("no dash, no Owned wording, and numbers are not clipped", async ({ page }) => {
  await page.goto("/expressions?group=none&sort=proof&dir=desc");
  const table = page.locator("table");
  await expect(rows(page).first()).toBeVisible();
  const text = (await table.textContent()) ?? "";
  expect(text).not.toMatch(/—|–$/);
  expect(text).not.toMatch(/owned/i);
  await expect(page.getByRole("button", { name: /owned/i })).toHaveCount(0);
  const clipped = await page.locator("tbody td.tabular-nums").evaluateAll((cells) => cells.filter((c) => c.scrollWidth > c.clientWidth).length);
  expect(clipped).toBe(0);
});

// ---- Mashbill Style filter ----

test.describe("Mashbill Style filter", () => {
  // The first spec in this file counts exactly 120 labels, so these rows are added late and removed after.
  test.beforeAll(async () => {
    await seedStyleLabels(MEMBER.username);
  });
  test.afterAll(removeStyleLabels);

  /** A row is named from its content, so its count is part of the name: "Rye Whiskey · High-rye 2". */
  const style = (page: Page, name: string, count?: number) => page.getByRole("checkbox", { name: count === undefined ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\d+$`) : `${name} ${count}`, exact: count !== undefined });
  const chip = (page: Page) => page.getByRole("button", { name: "Filter by mashbill style" });
  const popover = (page: Page) => page.locator("[data-slot=popover-content]");
  const listText = (page: Page) => page.getByRole("group", { name: "Mashbill style" }).getByRole("checkbox").evaluateAll((els) => els.map((el) => el.textContent));
  /** Every row of the list for the seeded labels, with the hidden family prefix on each style and the count of labels last. */
  const ALL_ROWS = [
    "Rye Whiskey3", "Rye Whiskey · Barely legal rye1", "Rye Whiskey · High-rye2",
    "Four Grain Bourbon1",
    "Wheated Bourbon4", "Wheated Bourbon · Traditional wheat2", "Wheated Bourbon · Medium wheat1", "Wheated Bourbon · No style1",
    "Rye-recipe Bourbon1", "Rye-recipe Bourbon · Traditional rye1",
    "Unknown1",
  ];

  test("sits between Brand and Incomplete and lists every family with counts of labels, each row named with its count", async ({ page }) => {
    await page.goto("/expressions?q=Sty");
    const chips = await page.getByRole("group", { name: "Filters" }).getByRole("button").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    expect(chips).toEqual(["Filter by category", "Filter by brand", "Filter by mashbill style", "Filter by incomplete"]);
    await chip(page).click();
    // A blend counts under each of its families once; the family count is every label with that family.
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    expect(await listText(page)).toEqual(ALL_ROWS);
    await expect(style(page, "Rye Whiskey · High-rye", 2)).toBeVisible();
    await expect(style(page, "Wheated Bourbon", 4)).toBeVisible();
    await expect(style(page, "Wheated Bourbon · No style", 1)).toBeVisible();
  });

  test("one pick names itself on the chip, two show a number, Clear empties it", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await style(page, "Wheated Bourbon").click();
    await expect(page).toHaveURL(/style=wheated-bourbon(&|$)/);
    await expect(chip(page)).toHaveText("Mashbill Style · Wheated Bourbon");
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByText("Sty Blend", { exact: true })).toBeVisible();

    await style(page, "Unknown").click();
    await expect(chip(page)).toHaveText("Mashbill Style · 2");
    await expect(rows(page)).toHaveCount(5);

    await page.getByRole("dialog", { name: "Mashbill Style filter" }).getByRole("button", { name: "Clear" }).click();
    await expect(page).not.toHaveURL(/style=/);
    await expect(chip(page)).toHaveText("Mashbill Style");
    await expect(rows(page)).toHaveCount(9);
  });

  test("untick and retick a style: the family stays mixed with a dash, the chip counts the picks, one click picks the family", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await style(page, "Wheated Bourbon").click();
    await expect(page).toHaveURL(/style=wheated-bourbon(&|$)/);
    await style(page, "Wheated Bourbon · Medium wheat").click();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Ftraditional-wheat%2Cwheated-bourbon%2Fnone(&|$)/);
    await style(page, "Wheated Bourbon · Medium wheat").click();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Ftraditional-wheat%2Cwheated-bourbon%2Fmedium-wheat%2Cwheated-bourbon%2Fnone(&|$)/);
    await expect(chip(page)).toHaveText("Mashbill Style · 3");
    const family = style(page, "Wheated Bourbon");
    await expect(family).toHaveAttribute("aria-checked", "mixed");
    await expect(family.locator("svg")).toHaveClass(/lucide-minus/);
    await expect(family.locator("svg")).toHaveClass(/opacity-100/);
    for (const name of ["Traditional wheat", "Medium wheat", "No style"]) await expect(style(page, `Wheated Bourbon · ${name}`)).toHaveAttribute("aria-checked", "true");
    await family.click();
    await expect(page).toHaveURL(/style=wheated-bourbon(&|$)/);
    await expect(chip(page)).toHaveText("Mashbill Style · Wheated Bourbon");
    await expect(family).toHaveAttribute("aria-checked", "true");
  });

  test("the counts do not shrink when a filter narrows the list, even for a family outside the results", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    const before = await listText(page);
    expect(before).toEqual(ALL_ROWS);
    await page.keyboard.press("Escape");
    // Four labels match; Four Grain, Rye-recipe and Unknown are outside them.
    await page.goto("/expressions?q=Sty&group=none&style=wheated-bourbon");
    await expect(rows(page)).toHaveCount(4);
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    expect(await listText(page)).toEqual(before);
    await page.keyboard.press("Escape");
    // Narrowed by search as well: the counts are still the account's.
    await page.goto("/expressions?q=Sty+Unknown&group=none");
    await expect(rows(page)).toHaveCount(1);
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    expect(await listText(page)).toEqual(before);
  });

  test("a style narrows with Category, and Clear Filters clears both", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await style(page, "Rye Whiskey").click();
    await expect(rows(page)).toHaveCount(3);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Filter by category" }).click();
    await page.getByRole("checkbox", { name: /^Rye/ }).first().click();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByText("Sty Blend", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Clear Filters" }).click();
    await expect(page).not.toHaveURL(/style=|category=/);
  });

  test("two quick picks while the first navigation is pending both land, and Back and Clear leave the list matching the URL", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    await page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await style(page, "Wheated Bourbon").click();
    await style(page, "Unknown").click();
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "true");
    await expect(page).toHaveURL(/style=wheated-bourbon%2Cunknown(&|$)/, { timeout: 15_000 });
    await expect(rows(page)).toHaveCount(5);
    await expect(chip(page)).toHaveText("Mashbill Style · 2");
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "true");

    await page.goBack();
    await expect(page).not.toHaveURL(/style=/, { timeout: 15_000 });
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "false");
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "false");
    await page.goForward();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Cunknown(&|$)/, { timeout: 15_000 });
    await page.getByRole("dialog", { name: "Mashbill Style filter" }).getByRole("button", { name: "Clear" }).click();
    await expect(page).not.toHaveURL(/style=/, { timeout: 15_000 });
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "false");
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "false");
  });

  test("a style and then a Category picked before the first navigation commits are both kept, in the URL and ticked", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    await page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    await style(page, "Rye Whiskey").click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Filter by category" }).click();
    const category = page.getByRole("dialog", { name: "Category filter" }).getByRole("checkbox", { name: /^Rye/ }).first();
    await category.click();
    await expect(category).toHaveAttribute("aria-checked", "true");
    await expect(page).toHaveURL(/(?=.*style=rye-whiskey)(?=.*category=\d+)/, { timeout: 20_000 });
    await page.unroute(/_rsc=/);
    await expect(rows(page)).toHaveCount(2);
    await expect(category).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await chip(page).click();
    await expect(style(page, "Rye Whiskey")).toHaveAttribute("aria-checked", "true");
  });

  test.describe("with more matching labels than a page", () => {
    test.beforeAll(async () => {
      await seedBulkStyleLabels(MEMBER.username);
    });
    test.afterAll(removeBulkStyleLabels);

    test("picking a style from page two goes to page one, the pager keeps it, and a rail jump to another page keeps it and lands on matching rows", async ({ page }) => {
      await page.goto("/expressions?size=25&page=2");
      await expect(page.getByText(/^Showing 26–50 of \d+ labels$/)).toBeVisible();
      await chip(page).click();
      await style(page, "Four Grain Bourbon").click();
      await expect(page).toHaveURL(/style=four-grain-bourbon/);
      await expect(page).not.toHaveURL(/page=/);
      await expect(page.getByText("Showing 1–25 of 61 labels")).toBeVisible();
      await page.keyboard.press("Escape");

      const pages = page.getByRole("navigation", { name: "Pages" });
      await pages.getByRole("link", { name: "Next", exact: true }).click();
      await expect(page).toHaveURL(/(?=.*style=four-grain-bourbon)(?=.*page=2)/);
      await expect(page.getByText("Showing 26–50 of 61 labels")).toBeVisible();

      await page.goto("/expressions?size=25&style=four-grain-bourbon");
      await expect(page.getByText("Showing 1–25 of 61 labels")).toBeVisible();
      // S (Stylewood) is the last brand with a matching label: page 3, one row.
      await page.getByRole("navigation", { name: "Jump by Brand" }).getByRole("link", { name: "S", exact: true }).click();
      await expect(page).toHaveURL(/(?=.*style=four-grain-bourbon)(?=.*page=3)/);
      await expect(page.getByText("Showing 51–61 of 61 labels")).toBeVisible();
      await expect(rows(page)).toHaveCount(11);
      await expect(page.getByText("Sty Four", { exact: true })).toBeVisible();
      await expect(page.getByText("Sty Unknown", { exact: true })).toHaveCount(0);
    });
  });

  test("each popover fits short and narrow screens with one scrolling box and Clear in view", async ({ page }) => {
    for (const [width, height] of [[800, 400], [390, 844], [320, 700]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/expressions?q=Sty");
      for (const name of ["Filter by category", "Filter by brand", "Filter by mashbill style", "Filter by incomplete"]) {
        const where = `${name} at ${width}x${height}`;
        await page.getByRole("button", { name }).click();
        await expect(popover(page)).toBeVisible();
        const box = (await popover(page).boundingBox())!;
        expect(box.x, where).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, where).toBeLessThanOrEqual(width);
        expect(box.y, where).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, where).toBeLessThanOrEqual(height);
        const clear = (await popover(page).getByRole("button", { name: "Clear" }).boundingBox())!;
        expect(clear.y + clear.height, where).toBeLessThanOrEqual(height);
        const boxes = await popover(page).evaluate((root) =>
          [root, ...root.querySelectorAll("*")].filter((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1).length,
        );
        expect(boxes, where).toBeLessThanOrEqual(1);
        if (height === 400 && name !== "Filter by brand") expect(boxes, where).toBe(1);
        await page.keyboard.press("Escape");
        await expect(popover(page)).toHaveCount(0);
      }
    }
  });

  test("the closed chips keep their names and read the picks out as their description", async ({ page }) => {
    await page.goto("/expressions?q=Sty&style=rye-whiskey%2Cunknown");
    await expect(chip(page)).toHaveAccessibleName("Filter by mashbill style");
    await expect(chip(page)).toHaveAccessibleDescription("Selected: Rye Whiskey, Unknown");
    await expect(page.getByRole("button", { name: "Filter by category" })).toHaveAccessibleDescription("");
    await page.goto("/expressions?q=Sty&inc=any");
    await expect(page.getByRole("button", { name: "Filter by incomplete" })).toHaveAccessibleDescription("Selected: Any Missing Detail");
    await expect(page.getByRole("button", { name: "Filter by incomplete" })).toHaveAccessibleName("Filter by incomplete");
  });

  test("on a phone the whole popover keeps a 16px margin, the list scrolls under the wheel, and a row below the fold can be used", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/expressions?q=Sty");
    await chip(page).click();
    const list = page.getByRole("group", { name: "Mashbill style" });
    await expect(list).toBeVisible();
    // The whole popover, Clear footer included.
    const box = (await popover(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(390 - (box.x + box.width)).toBeGreaterThanOrEqual(16);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    const clear = (await popover(page).getByRole("button", { name: "Clear" }).boundingBox())!;
    expect(clear.x + clear.width).toBeLessThanOrEqual(390 - 16);
    expect(clear.y + clear.height).toBeLessThanOrEqual(844);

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
    await expect(chip(page)).toHaveText("Mashbill Style · Unknown");
  });

  test("a failed data request falls back to a full page load, and the ticks then agree with the URL and keep working", async ({ page }) => {
    await page.goto("/expressions?q=Sty&group=none");
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toBeVisible();
    // The router's data request fails; the document request is let through.
    await page.route(/_rsc=/, (route) => route.abort());
    await style(page, "Wheated Bourbon").click();
    await expect(page).toHaveURL(/style=wheated-bourbon(&|$)/);
    await expect(chip(page)).toHaveText("Mashbill Style · Wheated Bourbon");
    await expect(rows(page)).toHaveCount(4);
    await chip(page).click();
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "false");
    // A further click works once the router can fetch again.
    await page.unroute(/_rsc=/);
    await style(page, "Unknown").click();
    await expect(page).toHaveURL(/style=wheated-bourbon%2Cunknown(&|$)/);
    await expect(chip(page)).toHaveText("Mashbill Style · 2");
    await expect(style(page, "Wheated Bourbon")).toHaveAttribute("aria-checked", "true");
    await expect(style(page, "Unknown")).toHaveAttribute("aria-checked", "true");
  });

  test("on a 320px phone the Incomplete and Mashbill Style popovers both stay inside the screen, Clear included", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/expressions?q=Sty");
    for (const name of ["Filter by incomplete", "Filter by mashbill style"]) {
      await page.getByRole("button", { name }).click();
      await expect(popover(page)).toBeVisible();
      const box = (await popover(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(16);
      expect(320 - (box.x + box.width)).toBeGreaterThanOrEqual(16);
      expect(box.y + box.height).toBeLessThanOrEqual(700);
      const clear = (await popover(page).getByRole("button", { name: "Clear" }).boundingBox())!;
      expect(clear.x).toBeGreaterThanOrEqual(0);
      expect(clear.x + clear.width).toBeLessThanOrEqual(320 - 16);
      await page.keyboard.press("Escape");
      await expect(popover(page)).toHaveCount(0);
    }
  });
});
