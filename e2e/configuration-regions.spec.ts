import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { ADMIN, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { startStubGeo } from "./support/stub-geo";
import { assertThrowawayDatabase } from "./support/tournament-field";

test.describe.configure({ mode: "serial" });

let stub: Awaited<ReturnType<typeof startStubGeo>>;

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  stub = await startStubGeo(1971);
});

test.afterAll(async () => {
  await stub?.close();
});

test("filters stores by place precision and searches within that class", async ({ page }) => {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  const city = "Precision City";
  const state = "Precision State";
  const country = "Precision Country";
  const empty = "Precision Empty";
  const online = "Precision Online";
  let counts: { all: number; city: number; state: number; country: number; none: number };
  let noPlaceNames: string[];

  try {
    await db`
      INSERT INTO stores (owner_id, name, slug, city, state, country, is_online)
      SELECT users.id, v.* FROM users CROSS JOIN (VALUES
        (${city}, 'precision-city', 'Louisville', 'Kentucky', 'USA', false),
        (${state}, 'precision-state', null, 'Kentucky', null, false),
        (${country}, 'precision-country', null, null, 'Scotland', false),
        (${empty}, 'precision-empty', null, null, null, false),
        (${online}, 'precision-online', 'Edinburgh', null, 'Scotland', true)
      ) AS v(name, slug, city, state, country, is_online)
      WHERE users.username = ${ADMIN.username}
    `;
    const [result] = await db<typeof counts[]>`
      SELECT count(*)::int AS "all",
             count(*) FILTER (WHERE NOT is_online AND city IS NOT NULL)::int AS city,
             count(*) FILTER (WHERE NOT is_online AND city IS NULL AND state IS NOT NULL)::int AS state,
             count(*) FILTER (WHERE NOT is_online AND city IS NULL AND state IS NULL AND country IS NOT NULL)::int AS country,
             count(*) FILTER (WHERE is_online OR (city IS NULL AND state IS NULL AND country IS NULL))::int AS none
      FROM stores WHERE owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})
    `;
    counts = result!;
    const rows = await db<{ name: string }[]>`
      SELECT name::text FROM stores
      WHERE owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})
        AND (is_online OR (city IS NULL AND state IS NULL AND country IS NULL))
      ORDER BY name
    `;
    noPlaceNames = rows.map(({ name }) => name);
  } finally {
    await db.end();
  }

  await signIn(page);
  await page.goto("/admin/stores");

  const filter = page.getByRole("group", { name: "Place precision" });
  const button = (label: string, count: number) => filter.getByRole("button", { name: `${label} (${count})`, exact: true });
  const stateOnly = button("State only", counts.state);
  const noPlace = button("No place", counts.none);
  const all = button("All", counts.all);
  const rows = page.getByRole("table").getByRole("rowgroup").last().getByRole("row");
  const names = rows.getByRole("cell").and(page.locator("td:first-child"));

  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(noPlace).toBeVisible();
  await expect(button("City", counts.city)).toBeVisible();
  await expect(stateOnly).toBeVisible();
  await expect(button("Country only", counts.country)).toBeVisible();

  await stateOnly.click();
  await expect(stateOnly).toHaveAttribute("aria-pressed", "true");
  await expect(names).toHaveText([state]);

  await noPlace.click();
  await expect(names).toHaveText(noPlaceNames);
  const search = page.getByRole("searchbox", { name: "Search stores" });
  await search.fill("Precision Online");
  await expect(names).toHaveText([online]);
  await search.fill("Precision City");
  await expect(rows).toHaveCount(0);
  await search.clear();

  await all.click();
  await expect(rows).toHaveCount(counts.all);
});

test("draws Kentucky, Ontario, and Scotland and opens only Kentucky's records", async ({ page }, testInfo) => {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  let total: number;
  try {
    await db`
      INSERT INTO stores (owner_id, name, slug, state, country)
      SELECT users.id, v.* FROM users CROSS JOIN (VALUES
        ('Second Kentucky', 'second-kentucky', 'Kentucky', 'USA'),
        ('Ontario Shop', 'ontario-shop', 'ontario', null),
        ('Speyside Shop', 'speyside-shop', 'Speyside', 'Scotland')
      ) AS v(name, slug, state, country)
      WHERE users.username = ${ADMIN.username}
    `;
    await db`UPDATE stores SET latitude = 38.2527, longitude = -85.7585 WHERE slug = 'precision-city'
      AND owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})`;
    const [counts] = await db<{ total: number }[]>`
      SELECT count(*)::int AS total FROM stores
      WHERE NOT is_online AND owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})
    `;
    total = counts!.total;
  } finally {
    await db.end();
  }

  await signIn(page);
  await page.goto("/admin/stores");

  const map = page.getByTestId("place-map");
  await expect(map).toHaveAttribute("data-region-count", "3", { timeout: 15000 });
  await expect(map).toHaveAttribute("data-pin-count", "1");
  await expect.poll(() => page.evaluate(() => window.__placeMap?.regions)).toBe(3);
  await expect(page.getByTestId("place-count")).toHaveText(`5 of ${total} have a location`);
  await expect(page.getByRole("region", { name: "Map", exact: true }).getByRole("link", { name: "Speyside Shop" })).toHaveAttribute("href", "/stores/speyside-shop");
  await expect.poll(() => page.evaluate(() => window.__placeMap?.ready), { timeout: 20000 }).toBe(true);
  await map.screenshot({ path: testInfo.outputPath("region-shading.png") });

  await page.evaluate(() => window.__placeMap?.openRegion("region:US-KY"));
  const card = page.getByRole("region", { name: "Kentucky" });
  await expect(card).toContainText("2 records");
  const links = card.getByRole("link");
  await expect(links).toHaveText(["Precision State", "Second Kentucky"]);
  await expect(links.first()).toHaveAttribute("href", "/stores/precision-state");
  await expect(links.last()).toHaveAttribute("href", "/stores/second-kentucky");
  await expect(card.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();

  // The count is a keyboard-accessible way to select the same region as the fill.
  const kentucky = map.getByRole("button", { name: "Kentucky, 2 records" });
  await kentucky.click();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Close" }).click();
  await expect(kentucky).toBeFocused();

  await page.goto("/stores/precision-state");
  await expect(map).toHaveAttribute("data-region-count", "1");
  await expect(map).toHaveAttribute("data-pin-count", "0");
  await expect.poll(() => page.evaluate(() => window.__placeMap?.ready), { timeout: 20000 }).toBe(true);
  await map.screenshot({ path: testInfo.outputPath("kentucky-shading.png") });
  await page.goto("/stores/precision-country");
  await expect(map).toHaveAttribute("data-region-count", "1");
  await expect.poll(() => page.evaluate(() => window.__placeMap?.ready), { timeout: 20000 }).toBe(true);
  await map.screenshot({ path: testInfo.outputPath("scotland-shading.png") });
  await page.goto("/stores/precision-empty");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Precision Empty");
  await expect(map).toHaveCount(0);
});

test("keeps the filter, location count, and unmatched links when WebGL is unavailable", async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (["webgl", "webgl2", "experimental-webgl"].includes(kind)) return null;
      return (getContext as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof getContext;
  });
  await page.goto("/admin/stores");
  await expect(page.getByText("The map couldn’t start. The table below has everything.")).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId("place-count")).toHaveText(/^5 of \d+ have a location$/);
  await expect(page.getByRole("region", { name: "Map", exact: true }).getByRole("link", { name: "Speyside Shop" })).toHaveAttribute("href", "/stores/speyside-shop");
  await page.getByRole("group", { name: "Place precision" }).getByRole("button", { name: /State only/ }).click();
  await expect(page.getByRole("table").getByText("Ontario Shop")).toBeVisible();
  await expect(page.getByRole("table").getByText("Precision City")).toHaveCount(0);
});

test("a distillery with only the old USA default has no place or map", async ({ page }) => {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  try {
    await db`
      INSERT INTO distilleries (owner_id, name, slug, country)
      SELECT id, 'Legacy Default Distillery', 'legacy-default-distillery', 'USA'
      FROM users WHERE username = ${ADMIN.username}
    `;
  } finally {
    await db.end();
  }

  await signIn(page);
  await page.goto("/admin/distilleries");
  const filter = page.getByRole("group", { name: "Place precision" });
  const row = page.getByRole("table").getByRole("row", { name: /Legacy Default Distillery/ });
  await filter.getByRole("button", { name: /Country only/ }).click();
  await expect(row).toHaveCount(0);
  await filter.getByRole("button", { name: /No place/ }).click();
  await expect(row).toBeVisible();
  await page.goto("/distilleries/legacy-default-distillery");
  await expect(page.getByRole("heading", { name: "Legacy Default Distillery" })).toBeVisible();
  await expect(page.getByTestId("place-map")).toHaveCount(0);
});

test("hides undisclosed distillery regions until requested and keeps their table records", async ({ page }) => {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  try {
    await db`
      INSERT INTO distilleries (owner_id, name, slug, city, state, country, disclosure, latitude, longitude)
      SELECT users.id, v.* FROM users CROSS JOIN (VALUES
        ('Named Minnesota Map Distillery', 'named-minnesota-map-distillery', null, 'Minnesota', 'USA', 'named', null, null),
        ('Test Undisclosed Minnesota', 'test-undisclosed-minnesota', null, 'Minnesota', 'USA', 'undisclosed', null, null),
        ('Test Undisclosed Canada', 'test-undisclosed-canada', null, null, 'Canada', 'undisclosed', null, null),
        ('Test Undisclosed Pinned', 'test-undisclosed-pinned', 'Paris', null, 'France', 'undisclosed', 48.86, 2.35)
      ) AS v(name, slug, city, state, country, disclosure, latitude, longitude)
      WHERE users.username = ${ADMIN.username}
    `;
  } finally {
    await db.end();
  }

  await signIn(page);
  await page.goto("/admin/distilleries");
  const map = page.getByTestId("place-map");
  const show = page.getByRole("checkbox", { name: "Show undisclosed regions" });
  await expect(show).not.toBeChecked();
  await expect(page.getByRole("table").getByText("Test Undisclosed Canada", { exact: true })).toBeVisible();
  await expect(map.getByRole("button", { name: "Minnesota, 1 record", exact: true })).toBeVisible();
  await expect(map.getByRole("button", { name: /^Canada,/ })).toHaveCount(0);
  const pinCount = Number(await map.getAttribute("data-pin-count"));
  expect(pinCount).toBeGreaterThan(0);

  await show.check();
  await expect(map.getByRole("button", { name: "Minnesota, 2 records", exact: true })).toBeVisible();
  await expect(map.getByRole("button", { name: "Canada, 1 record", exact: true })).toBeVisible();
  await expect(map).toHaveAttribute("data-pin-count", String(pinCount));

  await show.uncheck();
  await expect(map.getByRole("button", { name: "Minnesota, 1 record", exact: true })).toBeVisible();
  await expect(map.getByRole("button", { name: /^Canada,/ })).toHaveCount(0);
});

test("keeps the UK, Scotland, and Highland count buttons separately clickable", async ({ page }) => {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  try {
    await db`
      INSERT INTO stores (owner_id, name, slug, state, country)
      SELECT users.id, v.* FROM users CROSS JOIN (VALUES
        ('Across Britain', 'across-britain', null, 'United Kingdom'),
        ('Highland Shop', 'highland-shop', 'Highland', 'Scotland')
      ) AS v(name, slug, state, country)
      WHERE users.username = ${ADMIN.username}
    `;
    // The three coincident markers are centred here in the shipped geometry.
    await db`UPDATE stores SET latitude = 57.585, longitude = -5.07525
      WHERE slug = 'precision-city' AND owner_id = (SELECT id FROM users WHERE username = ${ADMIN.username})`;
  } finally {
    await db.end();
  }

  await signIn(page);
  await page.goto("/admin/stores");
  const map = page.getByTestId("place-map");
  await expect.poll(() => page.evaluate(() => window.__placeMap?.ready), { timeout: 20000 }).toBe(true);

  const cases = [
    { region: "United Kingdom", record: "Across Britain" },
    { region: "Scotland", record: "Precision Country" },
    { region: "Highland", record: "Highland Shop" },
  ];
  const markers = cases.map(({ region }) => map.getByRole("button", { name: `${region}, 1 record`, exact: true }));
  for (const marker of markers) await expect(marker).toBeVisible();
  const boxes = (await Promise.all(markers.map((marker) => marker.boundingBox()))).map((box) => box!);
  const overlaps = (a: typeof boxes[number], b: typeof boxes[number]) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(boxes.some((box, index) => boxes.slice(index + 1).some((next) => overlaps(box, next)))).toBe(false);

  const viewport = map.locator(".maplibregl-canvas-container");
  await viewport.evaluate((element) => {
    element.setAttribute("data-observed-map-clicks", "0");
    element.addEventListener("click", () => {
      const count = Number(element.getAttribute("data-observed-map-clicks"));
      element.setAttribute("data-observed-map-clicks", String(count + 1));
    });
  });
  for (const [index, { region, record }] of cases.entries()) {
    await markers[index]!.click();
    const card = page.getByRole("region", { name: region, exact: true });
    await expect(card.getByRole("link")).toHaveText(record);
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(page).toHaveURL("/admin/stores");
  }
  await expect(viewport).toHaveAttribute("data-observed-map-clicks", "0");
});
