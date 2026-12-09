import { expect, test } from "@playwright/test";
import { MEMBER, signIn, signOut } from "./support/auth";
import { resetDatabase } from "./support/db";

/** Unique per run, so repeated runs against the same database do not collide. */
const stamp = () => Math.random().toString(36).slice(2, 8);

// The final test visits the rows created earlier in this file as another account.
test.describe.configure({ mode: "serial" });
let storePath: string;
let cooperagePath: string;

test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("a list name opens its entity page", async ({ page }) => {
  await page.goto("/admin/distilleries");
  const link = page.getByRole("link", { name: "Bardstown Bourbon Company", exact: true });
  await expect(link).toHaveAttribute("href", "/distilleries/bardstown-bourbon-company");
  await link.click();
  await expect(page).toHaveURL("/distilleries/bardstown-bourbon-company");
  await expect(page.locator("h1")).toHaveText("Bardstown Bourbon Company");
});

test("the Bottles count in a list equals the entity page's figure", async ({ page }) => {
  // Compared on a row that has bottles, so an always-zero count cannot agree with an empty page. This does not catch a key mix-up in
  // COUNT_FILTER_KEY (the seeded rows all have id 1, so two filters can agree by coincidence): the pages build their preset from that same
  // map, and counts.test.ts pins it. Two resources, not all eight: each extra list and page is another cold route for the dev server.
  for (const resource of ["brands", "distilleries"]) {
    await page.goto(`/admin/${resource}`);
    await expect(page.locator("tbody tr").first()).toBeVisible();
    const headers = await page.locator("thead th").allTextContents();
    const bottlesIndex = headers.findIndex((text) => /Bottles/.test(text));
    expect(bottlesIndex, `${resource} has a Bottles column`).toBeGreaterThanOrEqual(0);

    // Prefer a row that has bottles: a count wired to the wrong filter is always 0, and would agree with an empty page.
    const counts = await page.locator("tbody tr").evaluateAll(
      (rows, index) => rows.map((tr) => (tr.querySelectorAll("td")[index]?.textContent ?? "").trim()),
      bottlesIndex,
    );
    const rowIndex = Math.max(0, counts.findIndex((count) => count !== "0"));
    const row = page.locator("tbody tr").nth(rowIndex);
    const listCount = counts[rowIndex]!;
    expect(listCount, `${resource} list count`).toMatch(/^\d+$/);
    expect(listCount, `${resource} has a row with bottles to compare`).not.toBe("0");
    await row.locator("td:first-child a").click();
    await expect(page).toHaveURL(new RegExp(`/${resource}/[^/?]+$`));
    // The first stat contains its label and then its numeric figure.
    await expect(page.locator(".stat-strip").first().locator("div").first().locator("p").last()).toHaveText(listCount);
  }

  // These two configuration sections deliberately have no entity pages or counts.
  for (const resource of ["tags", "categories"]) {
    await page.goto(`/admin/${resource}`);
    // The seeded baseline has no tags, so the list may be the empty state (no table): assert on what must never appear.
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /Bottles/ })).toHaveCount(0);
    await expect(page.locator("tbody tr td:first-child a")).toHaveCount(0);
  }
});

test("search narrows the list and treats special characters as text", async ({ page }) => {
  await page.goto("/admin/distilleries");
  const rows = page.locator("tbody tr");
  const links = page.locator("tbody tr td:first-child a");
  await expect(links.first()).toBeVisible();
  const total = await rows.count();
  expect(total).toBeGreaterThan(1);
  const firstName = await links.first().innerText();
  const search = page.getByRole("searchbox", { name: /Search distilleries/i });

  await search.fill("(");
  await expect(page.getByText(/No distilleries match/)).toBeVisible();
  await expect(rows).toHaveCount(0);

  await search.fill("");
  await search.fill(firstName.slice(0, 4).toLowerCase());
  await expect(rows).toHaveCount(1);
  await expect(links.first()).toHaveText(firstName);
  // Exact, so the map section's "N of M have a location" line is not mistaken for the search count.
  await expect(page.getByText(/^\d+ of \d+$/)).toHaveText(`1 of ${total}`);

  await search.fill("");
  await expect(rows).toHaveCount(total);
});

test("Edit on an entity page saves in place", async ({ page }) => {
  await page.goto("/brands/pursuit-spirits-brand");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  // Notes sits under More until the brand has some.
  const notes = dialog.getByLabel("Notes", { exact: true });
  if (!(await notes.isVisible())) await dialog.getByRole("button", { name: "Notes", exact: true }).click();
  await notes.fill("edited from the entity page");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("edited from the entity page").first()).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL("/brands/pursuit-spirits-brand");
});

test("changing a store's slug moves the page to the new URL", async ({ page }) => {
  // Letters only and capitalised: the store popup tidies a new name, and the slug is lower case.
  const letters = stamp().replace(/[^a-z]/g, "").padEnd(5, "x");
  const suffix = letters[0]!.toUpperCase() + letters.slice(1);
  const lower = suffix.toLowerCase();
  const name = `Check Store ${suffix}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/stores");
  await page.getByRole("button", { name: "Add store" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Save store" }).click();
  const link = page.getByRole("link", { name, exact: true });
  await expect(link).toHaveAttribute("href", `/stores/check-store-${lower}`);
  const oldPath = `/stores/check-store-${lower}`;
  await link.click();
  await expect(page).toHaveURL(oldPath);

  // The slug is edited in the full form, which the popup links to.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await dialog.getByLabel("URL Slug").fill(`moved-slug-${lower}`);
  await dialog.getByRole("button", { name: "Save store" }).click();
  const movedPath = `/stores/moved-slug-${lower}`;
  await page.waitForURL(`**${movedPath}`, { timeout: 20000 });
  await expect(page).toHaveURL(movedPath);
  await expect(page.locator("h1")).toHaveText(name);
  const oldResponse = await page.goto(oldPath);
  expect(oldResponse?.status()).toBe(404);

  await page.goto(movedPath);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "All fields" }).click();
  await dialog.getByLabel("URL Slug").fill("");
  const newName = `Check Store Two ${suffix}`;
  await dialog.getByLabel("Name", { exact: true }).fill(newName);
  await dialog.getByRole("button", { name: "Save store" }).click();
  storePath = `/stores/check-store-two-${lower}`;
  await page.waitForURL(`**${storePath}`, { timeout: 20000 });
  await expect(page).toHaveURL(storePath);
  await expect(page.locator("h1")).toHaveText(newName);
});

test("a company page lists its brands", async ({ page }) => {
  const response = await page.goto("/companies/pursuit-spirits");
  expect(response?.status()).toBe(200);
  await expect(page.locator("h1")).toHaveText("Pursuit Spirits");
  await expect(page.getByText("Brands", { exact: true })).toBeVisible();
  await expect(page.locator('a[href="/brands/pursuit-spirits-brand"]').first()).toBeVisible();
});

test("a company with no brands shows no Brands label and zero bottles", async ({ page }) => {
  // Letters only and capitalised: the company popup tidies a new name.
  const letters = stamp().replace(/[^a-z]/g, "").padEnd(5, "x");
  const name = `Empty Company ${letters[0]!.toUpperCase()}${letters.slice(1)}`;
  await page.goto("/admin/companies");
  await page.getByRole("button", { name: "Add company" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Save company" }).click();
  const link = page.getByRole("link", { name, exact: true });
  await expect(link).toBeVisible();
  const headers = await page.locator("thead th").allTextContents();
  const bottlesIndex = headers.findIndex((text) => /Bottles/.test(text));
  expect(bottlesIndex).toBeGreaterThanOrEqual(0);
  await expect(page.getByRole("row").filter({ has: link }).locator("td").nth(bottlesIndex)).toHaveText("0");
  await link.click();
  await expect(page.locator("h1")).toHaveText(name);
  await expect(page.getByText("Brands", { exact: true })).toHaveCount(0);
  await expect(page.locator(".stat-strip > div").first().locator("p").last()).toHaveText("0");
  await expect(page.getByText("Nothing on the shelf from this company yet.")).toBeVisible();
});

test("a cooperage can be created, listed, linked and opened", async ({ page }) => {
  // Letters only and capitalised: the cooperage popup tidies a new name, and the slug is lower case.
  const letters = stamp().replace(/[^a-z]/g, "").padEnd(5, "x");
  const suffix = letters[0]!.toUpperCase() + letters.slice(1);
  const name = `Test Cooperage ${suffix}`;
  await page.goto("/admin/cooperages");
  await page.getByRole("button", { name: "Add cooperage" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Save cooperage" }).click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  await page.goto("/admin");
  await page.getByRole("navigation", { name: "Configuration sections" }).getByRole("link", { name: "Cooperages" }).click();
  await expect(page).toHaveURL("/admin/cooperages");
  const link = page.getByRole("link", { name, exact: true });
  cooperagePath = `/cooperages/test-cooperage-${suffix.toLowerCase()}`;
  await expect(link).toHaveAttribute("href", cooperagePath);
  await expect(page.getByRole("columnheader", { name: /Bottles/ })).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(cooperagePath);
  await expect(page.getByText("Cooperage", { exact: true }).first()).toBeVisible();
  await expect(page.locator("h1")).toHaveText(name);
});

test("another account cannot open this account's entity pages", async ({ page }) => {
  expect(storePath).toMatch(/^\/stores\/.+/);
  expect(cooperagePath).toMatch(/^\/cooperages\/.+/);
  await signOut(page);
  await signIn(page, MEMBER.username);
  for (const path of ["/companies/pursuit-spirits", cooperagePath, storePath]) {
    // A request, not a navigation: the status is what matters, and rendering the dev server's not-found page needs memory this host often lacks.
    const response = await page.request.get(path);
    expect(response.status(), `Member visits ${path}`).toBe(404);
  }
});
