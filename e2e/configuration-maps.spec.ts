import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { startStubGeo } from "./support/stub-geo";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** Unique per run; letters only and capitalised so the popup's name tidying leaves it as typed. */
const stamp = () => {
  const letters = Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6).padEnd(6, "x");
  return letters[0]!.toUpperCase() + letters.slice(1);
};

test.describe.configure({ mode: "serial" });

const STUB_PORT = 1971;
let stub: Awaited<ReturnType<typeof startStubGeo>>;
const sql = () => postgres(process.env.DATABASE_URL ?? "", { max: 1, onnotice: () => {} });

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  // The app under test is started with its geocoder and tile settings pointing here (the scratch env script does that).
  stub = await startStubGeo(STUB_PORT);
});

test.afterAll(async () => {
  await stub?.close();
});

/** The pin a store row has now, straight from the database. */
async function pinOf(name: string): Promise<{ latitude: number | null; longitude: number | null } | null> {
  const db = sql();
  try {
    const [row] = await db<{ latitude: number | null; longitude: number | null }[]>`SELECT latitude, longitude FROM stores WHERE name = ${name}`;
    return row ?? null;
  } finally {
    await db.end();
  }
}

async function addStore(page: Page, name: string, city: string) {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/stores");
  await page.getByRole("button", { name: "Add store" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  if (city !== "") {
    await dialog.getByLabel("City").fill(city);
    await dialog.getByLabel("State").fill("KY");
  }
  await dialog.getByRole("button", { name: "Save store" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
}

async function editCity(page: Page, name: string, city: string) {
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/stores");
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await dialog.getByLabel("City").fill(city);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("a cooperage's place is added in its popup, shows in the list, and reads back in both forms", async ({ page }) => {
  const suffix = stamp();
  const name = `Place Barrel ${suffix}`;
  const dialog = page.getByRole("dialog");
  await page.goto("/admin/cooperages");
  await page.getByRole("button", { name: "Add cooperage" }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Place", exact: true }).click();
  await dialog.getByLabel("City").fill("Louisville");
  await dialog.getByLabel("State").fill("KY");
  await dialog.getByRole("button", { name: "Save cooperage" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Louisville, Kentucky");

  await page.goto(`/cooperages/place-barrel-${suffix.toLowerCase()}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await dialog.getByRole("button", { name: "All fields" }).click();
  await expect(dialog.getByLabel("City")).toHaveValue("Louisville");
  await expect(dialog.getByLabel("State")).toHaveValue("Kentucky");
});

test("saving a store with a city pins it after the response, and a changed city moves, clears or keeps the pin", async ({ page }) => {
  const name = `Pin Store ${stamp()}`;
  await addStore(page, name, "Louisville");
  await expect.poll(async () => (await pinOf(name))?.latitude, { timeout: 20000 }).toBeCloseTo(38.2527, 3);

  // A new city is a new place: the old pin goes and the new one arrives.
  await editCity(page, name, "Lexington");
  await expect.poll(async () => (await pinOf(name))?.latitude, { timeout: 20000 }).toBeCloseTo(38.0406, 3);

  // A city the stub does not know: the old pin is cleared at once and no new one arrives (a miss is not an error).
  await editCity(page, name, "Nowhereville");
  await expect.poll(() => stub.searches.includes("Nowhereville"), { timeout: 20000 }).toBe(true);
  expect(await pinOf(name)).toEqual({ latitude: null, longitude: null });
});

test("turning Online on clears a store's pin and asks for nothing", async ({ page }) => {
  const name = `Online Pin ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await addStore(page, name, "Frankfort");
  await expect.poll(async () => (await pinOf(name))?.latitude, { timeout: 20000 }).toBeCloseTo(38.2009, 3);
  const before = stub.searches.length;

  await page.goto("/admin/stores");
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await dialog.getByRole("button", { name: "Online", exact: true }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 20000 });
  expect(await pinOf(name)).toEqual({ latitude: null, longitude: null });
  await page.waitForTimeout(2500);
  expect(stub.searches.length).toBe(before);
});

test("the list shows its map and count, and an entity page shows a small map only when it is pinned", async ({ page }) => {
  const suffix = stamp();
  const pinned = `Map Store ${suffix}`;
  const plain = `Plain Store ${suffix}`;
  await addStore(page, pinned, "Louisville");
  await addStore(page, `Map Store Two ${suffix}`, "Frankfort");
  await addStore(page, plain, "");
  await expect.poll(async () => (await pinOf(pinned))?.latitude, { timeout: 20000 }).not.toBeNull();
  await expect.poll(async () => (await pinOf(`Map Store Two ${suffix}`))?.latitude, { timeout: 20000 }).not.toBeNull();

  const db = sql();
  const [counts] = await db<{ total: number; pinned: number }[]>`
    SELECT count(*) FILTER (WHERE NOT is_online)::int AS total, count(*) FILTER (WHERE latitude IS NOT NULL)::int AS pinned FROM stores`;
  await db.end();

  await page.goto("/admin/stores");
  await expect(page.getByTestId("place-count")).toHaveText(`${counts!.pinned} of ${counts!.total} have a location`);
  await expect(page.getByTestId("place-map")).toHaveAttribute("data-pin-count", String(counts!.pinned));

  // The map reports itself: it started (and asked the tile host for tiles), or it said it could not and showed its one line.
  await expect.poll(() => page.evaluate(() => window.__placeMap?.ready === true || window.__placeMap?.failed === true), { timeout: 20000 }).toBe(true);
  const started = await page.evaluate(() => window.__placeMap?.ready === true);
  test.info().annotations.push({ type: "map", description: started ? "WebGL map started" : "WebGL unavailable here: fallback line shown" });
  if (started) await expect.poll(() => stub.tiles, { timeout: 10000 }).toBeGreaterThan(0);
  else await expect(page.getByText("The map couldn’t start.")).toBeVisible();

  await page.goto(`/stores/map-store-${suffix.toLowerCase()}`);
  await expect(page.getByTestId("place-map")).toHaveAttribute("data-pin-count", "1");
  await page.goto(`/stores/plain-store-${suffix.toLowerCase()}`);
  await expect(page.locator("h1")).toHaveText(plain);
  await expect(page.getByTestId("place-map")).toHaveCount(0);
});

test("a company map spans the same content width as the Details section", async ({ page }) => {
  const db = sql();
  try {
    await db`INSERT INTO companies (owner_id, name, slug, city, country, latitude, longitude)
             VALUES ((SELECT id FROM users WHERE username = 'admin'), 'Map Co', 'map-co', 'Paris', 'France', 48.86, 2.35)`;
  } finally {
    await db.end();
  }

  await page.goto("/admin/companies");
  await page.getByRole("link", { name: "Map Co", exact: true }).click();
  const map = page.getByTestId("place-map");
  const details = page.getByRole("region", { name: "Details", exact: true });
  await expect(map).toBeVisible();
  await expect(details).toBeVisible();

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const [mapBox, detailsBox] = await Promise.all([map.boundingBox(), details.boundingBox()]);
      if (!mapBox || !detailsBox) return Infinity;
      return Math.max(
        Math.abs(mapBox.x - detailsBox.x),
        Math.abs(mapBox.width - detailsBox.width),
      );
    }).toBeLessThan(2);
  }
});

test("an open map follows the app theme and system changes without restarting", async ({ page }) => {
  const db = sql();
  try {
    await db`INSERT INTO companies (owner_id, name, slug, city, country, latitude, longitude)
             VALUES ((SELECT id FROM users WHERE username = 'admin'), 'Theme Map Co', 'theme-map-co', 'Paris', 'France', 48.86, 2.35)`;
  } finally {
    await db.end();
  }

  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/companies/theme-map-co");
  const map = page.getByTestId("place-map");
  await expect(map).toHaveAttribute("data-map-theme", "light");
  await expect.poll(() => page.evaluate(() => window.__placeMap?.ready), { timeout: 20000 }).toBe(true);
  const canvas = map.locator("canvas");
  await canvas.evaluate((element) => element.setAttribute("data-initial-canvas", ""));

  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  await expect(map).toHaveAttribute("data-map-theme", "dark");
  await expect(canvas).toHaveAttribute("data-initial-canvas", "");
  await expect(map).toHaveAttribute("data-pin-count", "1");

  await page.getByRole("radio", { name: "System", exact: true }).click();
  await expect(map).toHaveAttribute("data-map-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(map).toHaveAttribute("data-map-theme", "dark");
  await expect(canvas).toHaveAttribute("data-initial-canvas", "");
});

test("default OpenFreeMap styles switch by theme and fall back when the style is unavailable", async ({ page }) => {
  test.skip(process.env.MAP_TILE_URL !== undefined, "Requires the default basemap configuration");

  const db = sql();
  try {
    await db`INSERT INTO companies (owner_id, name, slug, city, country, latitude, longitude)
             VALUES ((SELECT id FROM users WHERE username = 'admin'), 'Basemap Co', 'basemap-co', 'Paris', 'France', 48.86, 2.35)`;
  } finally {
    await db.end();
  }

  let darkUnavailable = false;
  await page.route("https://tiles.openfreemap.org/styles/*", (route) => {
    const theme = new URL(route.request().url()).pathname.split("/").at(-1);
    const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
    return darkUnavailable && theme === "fiord"
      ? route.fulfill({ status: 503, headers })
      : route.fulfill({
        headers,
        json: {
          version: 8,
          sources: { test: { type: "raster", tiles: [`http://127.0.0.1:1971/tiles/${theme}/{z}/{x}/{y}.png`], tileSize: 256 } },
          layers: [{ id: "test-base", type: "raster", source: "test" }],
        },
      });
  });
  await page.route("https://tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204 }));

  await page.emulateMedia({ colorScheme: "light" });
  const lightTile = page.waitForRequest("**/tiles/liberty/**");
  await page.goto("/companies/basemap-co");
  await lightTile;
  const map = page.getByTestId("place-map");
  const darkTile = page.waitForRequest("**/tiles/fiord/**");
  await page.emulateMedia({ colorScheme: "dark" });
  await darkTile;
  await expect(map).toHaveAttribute("data-map-theme", "dark");
  await expect(map).toHaveAttribute("data-pin-count", "1");

  await page.emulateMedia({ colorScheme: "light" });
  await expect(map).toHaveAttribute("data-map-theme", "light");
  darkUnavailable = true;
  const fallbackTile = page.waitForRequest("https://tile.openstreetmap.org/**");
  await page.emulateMedia({ colorScheme: "dark" });
  await fallbackTile;
  await expect(map).toHaveAttribute("data-map-theme", "dark");
  await expect(map).toHaveAttribute("data-pin-count", "1");
});

test("when the map cannot start, the page says so in one line and still has its count and table", async ({ page }) => {
  // No WebGL: MapLibre cannot create its context.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (kind === "webgl" || kind === "webgl2" || kind === "experimental-webgl") return null;
      return (original as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof original;
  });
  await page.goto("/admin/stores");
  await expect(page.getByText("The map couldn’t start. The table below has everything.")).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId("place-count")).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  expect(await page.evaluate(() => window.__placeMap?.failed)).toBe(true);
});

test("Pin N places looks up the waiting places once each, pins the ones it can find, and updates the line", async ({ page }) => {
  const suffix = stamp();
  const db = sql();
  try {
    // Four stores with a city and no pin: three the stub knows and one it does not.
    for (const [i, city] of ["Louisville", "Lexington", "Bardstown", "Nowhereville"].entries()) {
      await db`INSERT INTO stores (owner_id, name, slug, city, state, country)
               VALUES ((SELECT id FROM users WHERE username = 'admin'), ${`Batch Store ${suffix} ${i}`}, ${`batch-store-${suffix.toLowerCase()}-${i}`}, ${city}, 'Kentucky', 'USA')`;
    }
    const counts = async () =>
      (await db<{ total: number; pinned: number; pinnable: number }[]>`
        SELECT count(*) FILTER (WHERE NOT is_online)::int AS total,
               count(*) FILTER (WHERE latitude IS NOT NULL)::int AS pinned,
               count(*) FILTER (WHERE city IS NOT NULL AND latitude IS NULL AND NOT is_online)::int AS pinnable FROM stores`)[0]!;
    const before = await counts();
    expect(before.pinnable).toBeGreaterThanOrEqual(4);

    await page.goto("/admin/stores");
    const button = page.getByRole("button", { name: `Pin ${before.pinnable} places` });
    await expect(button).toBeVisible();
    const searchesBefore = stub.searches.length;
    await button.click();
    await expect(page.getByTestId("pin-progress")).toContainText(/Pinned \d+/, { timeout: 45000 });

    // Each waiting place was looked up exactly once, and the three the stub knows now have pins.
    expect(stub.searches.length - searchesBefore).toBe(before.pinnable);
    const after = await counts();
    expect(after.pinned).toBe(before.pinned + 3);
    expect(after.pinnable).toBe(before.pinnable - 3);
    await expect(page.getByTestId("place-count")).toHaveText(`${after.pinned} of ${after.total} have a location`, { timeout: 15000 });
    await expect(page.getByRole("list", { name: "Places that couldn’t be pinned" }).getByText(
      `Batch Store ${suffix} 3 · Nowhereville, Kentucky`, { exact: true },
    )).toBeVisible();
    // What is left are the places it could not find, offered again for a later press.
    await expect(page.getByRole("button", { name: `Pin ${after.pinnable} ${after.pinnable === 1 ? "place" : "places"}` })).toBeVisible();
  } finally {
    await db.end();
  }
});

test("a store switched to Online and back gets its pin again without its place being retyped", async ({ page }) => {
  const name = `Back Pin ${stamp()}`;
  const dialog = page.getByRole("dialog");
  await addStore(page, name, "Bardstown");
  await expect.poll(async () => (await pinOf(name))?.latitude, { timeout: 20000 }).toBeCloseTo(37.8092, 3);

  const toggleOnline = async () => {
    await page.goto("/admin/stores");
    await page.getByRole("button", { name: `Edit ${name}` }).click();
    await dialog.getByRole("button", { name: "Online", exact: true }).click();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden({ timeout: 20000 });
  };
  await toggleOnline();
  expect(await pinOf(name)).toEqual({ latitude: null, longitude: null });
  // Back to a physical store: the place text is exactly what it was, and the pin comes back by itself.
  await toggleOnline();
  await expect.poll(async () => (await pinOf(name))?.latitude, { timeout: 20000 }).toBeCloseTo(37.8092, 3);
});
