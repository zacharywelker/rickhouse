import { expect, test, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { fixtures } from "../src/lib/map-link/__tests__/fixtures/kings-county-distillery.json";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { startStubGeo } from "./support/stub-geo";
import { assertThrowawayDatabase } from "./support/tournament-field";

const apple = fixtures.find(({ id }) => id === "apple-address-bar")!.url;
const bing = fixtures.find(({ id }) => id === "bing-full")!.url;
const google = fixtures.find(({ id }) => id === "google-full")!.url;
type Resource = "stores" | "distilleries" | "cooperages" | "companies";
const nameOf = { stores: "store", distilleries: "distillery", cooperages: "cooperage", companies: "company" } as const;
let stub: Awaited<ReturnType<typeof startStubGeo>>;
let holdReverse = false;
let releaseReverse: (() => void) | undefined;

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  stub = await startStubGeo(1971, {
    reverse: async () => {
      if (holdReverse) await new Promise<void>((resolve) => { releaseReverse = resolve; });
      return { address: { city: "Brooklyn", state: "New York", country: "United States", country_code: "us" } };
    },
  });
});

test.afterEach(() => {
  releaseReverse?.();
  releaseReverse = undefined;
  holdReverse = false;
});

test.afterAll(async () => { await stub?.close(); });

async function add(page: Page, resource: Resource) {
  await signIn(page);
  await page.goto(`/admin/${resource}`);
  await page.getByRole("button", { name: `Add ${nameOf[resource]}`, exact: true }).first().click();
  return page.getByRole("dialog");
}

async function importLink(dialog: Locator, url: string) {
  await dialog.getByLabel("Paste a maps link").fill(url);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
}

async function saved(dialog: Locator, resource: Resource, label?: string) {
  await dialog.getByRole("button", { name: label ?? `Save ${nameOf[resource]}`, exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

async function record(resource: Resource, name: string) {
  const db = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  try {
    const [result] = await db<{ row: Record<string, unknown> }[]>`
      SELECT to_jsonb(entity) AS row FROM ${db(resource)} AS entity WHERE name = ${name}
    `;
    return result?.row;
  } finally {
    await db.end();
  }
}

const exactPin = { city: "Brooklyn", state: "New York", country: "USA", latitude: 40.699625, longitude: -73.980238 };

for (const resource of ["cooperages", "distilleries", "companies"] as const) {
  test(`fills and saves a link in the ${nameOf[resource]} popup`, async ({ page }) => {
    const dialog = await add(page, resource);
    if (resource === "cooperages" || resource === "companies") {
      await dialog.getByRole("button", { name: "Place", exact: true }).click();
    }
    await importLink(dialog, apple);
    await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Kings County Distillery");
    await expect(dialog.getByLabel("City", { exact: true })).toHaveValue("Brooklyn");
    await expect(dialog.getByText("Pin ready.", { exact: false })).toBeVisible();
    await saved(dialog, resource);
    expect(await record(resource, "Kings County Distillery")).toMatchObject(exactPin);
  });
}

test("views a store pin, saves it, and replaces it with an approximate Bing pin in edit", async ({ page }) => {
  const dialog = await add(page, "stores");
  await importLink(dialog, apple);
  await expect(dialog.getByText("Pin ready.", { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "View pin" }).click();
  await expect(dialog.getByTestId("place-map")).toHaveAttribute("data-pin-count", "1", { timeout: 15_000 });
  await saved(dialog, "stores");
  expect(await record("stores", "Kings County Distillery")).toMatchObject(exactPin);

  await page.getByRole("button", { name: "Edit Kings County Distillery", exact: true }).click();
  await importLink(dialog, bing);
  await expect(dialog.getByText("From the map centre. Check the pin.", { exact: false })).toBeVisible();
  await saved(dialog, "stores", "Save changes");
  const row = await record("stores", "Kings County Distillery");
  expect(row).toMatchObject({ latitude: 40.699600, longitude: -73.980232, url: null });
  expect(JSON.stringify(row)).not.toContain("bing.com");
  expect(JSON.stringify(row)).not.toContain("maps.apple.com");
});

test("replaces a picker-supplied name and preserves the outer popup", async ({ page }) => {
  const outer = await add(page, "companies");
  await outer.getByLabel("Name", { exact: true }).fill("Outer Link Company");
  await outer.getByRole("combobox", { name: /Parent company/ }).click();
  await page.locator("[cmdk-input]").fill("Picker Link Company");
  await page.locator('[cmdk-item][data-value="__details__"]').click();
  const inner = page.getByRole("dialog").last();
  await inner.getByRole("button", { name: "Place", exact: true }).click();
  const link = new URL(apple);
  link.searchParams.set("name", "Imported Picker Company");
  await importLink(inner, link.href);
  await expect(inner.getByLabel("Name", { exact: true })).toHaveValue("Imported Picker Company");
  await expect(inner.getByLabel("City", { exact: true })).toHaveValue("Brooklyn");
  await inner.getByRole("button", { name: "Save company" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1, { timeout: 20_000 });
  await expect(outer.getByLabel("Name", { exact: true })).toHaveValue("Outer Link Company");
  expect(await record("companies", "Imported Picker Company")).toMatchObject(exactPin);
});

test("applies the imported place after a reverse lookup and permits manual save after a bad link", async ({ page }) => {
  const dialog = await add(page, "stores");
  holdReverse = true;
  await importLink(dialog, google.replace(/\/maps\/place\/[^/]+/, "/maps/place/Imported+Link+Store"));
  await expect.poll(() => Boolean(releaseReverse)).toBe(true);
  await dialog.getByLabel("Name", { exact: true }).fill("Manual Link Store");
  await dialog.getByLabel("City", { exact: true }).fill("Albany");
  await expect(dialog.getByRole("button", { name: "Save store", exact: true })).toBeDisabled();
  releaseReverse?.();
  await expect(dialog.getByText("Pin ready.", { exact: false })).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Imported Link Store");
  await expect(dialog.getByLabel("City", { exact: true })).toHaveValue("Brooklyn");
  await expect(dialog.getByLabel("Country", { exact: true })).toHaveValue("USA");
  await expect(dialog.getByRole("button", { name: "View pin" })).toBeVisible();
  await dialog.getByLabel("City", { exact: true }).fill("Albany");
  await importLink(dialog, "https://example.test/place");
  await expect(dialog.getByText(/Paste a Google Maps/)).toBeVisible();
  await saved(dialog, "stores");
  expect(await record("stores", "Imported Link Store")).toMatchObject({ city: "Albany", latitude: null, longitude: null });
});

test("lets someone remove a pin and drops it after a place edit even if they revert", async ({ page }) => {
  const dialog = await add(page, "stores");
  await dialog.getByLabel("Name", { exact: true }).fill("Remove Link Store");
  await importLink(dialog, apple);
  await dialog.getByRole("button", { name: "Remove imported pin" }).click();
  await expect(dialog.getByLabel("City", { exact: true })).toHaveValue("Brooklyn");
  await expect(dialog.getByRole("button", { name: "View pin" })).toHaveCount(0);
  await importLink(dialog, apple);
  await expect(dialog.getByText("Pin ready.", { exact: false })).toBeVisible();
  await dialog.getByLabel("City", { exact: true }).fill("Albany");
  await dialog.getByLabel("City", { exact: true }).fill("Brooklyn");
  await expect(dialog.getByRole("button", { name: "View pin" })).toHaveCount(0);
  await dialog.getByLabel("Name", { exact: true }).fill("Remove Link Store");
  await saved(dialog, "stores");
  expect(await record("stores", "Remove Link Store")).toMatchObject({ city: "Brooklyn", latitude: null, longitude: null });
});

test("keeps an online store unpinned when a link is imported", async ({ page }) => {
  const dialog = await add(page, "stores");
  await dialog.getByRole("button", { name: "Online", exact: true }).click();
  await importLink(dialog, apple);
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Kings County Distillery");
  await dialog.getByLabel("Name", { exact: true }).fill("Online Link Store");
  await expect(dialog.getByRole("button", { name: "View pin" })).toHaveCount(0);
  await saved(dialog, "stores");
  expect(await record("stores", "Online Link Store")).toMatchObject({ city: null, latitude: null, longitude: null, is_online: true });
});


test("clears a rejected preview warning on retry and on pin removal", async ({ page }) => {
  const dialog = await add(page, "stores");
  await dialog.getByLabel("Name", { exact: true }).fill("Recovered Link Store");
  let rejectNext = true;
  await page.route("**/admin/stores", async (route) => {
    const body = route.request().postData();
    const field = /(name="[^"]*mapImportPreview"\r\n\r\n)[^\r\n]+/;
    if (!rejectNext || !body || !field.test(body)) return route.continue();
    rejectNext = false;
    await route.continue({ postData: body.replace(field, "$1invalid") });
  });
  const warning = dialog.getByText("Import this link again or remove its pin before saving.");
  const save = dialog.getByRole("button", { name: "Save store", exact: true });
  const link = new URL(apple);
  link.searchParams.set("name", "Recovered Link Store");
  await importLink(dialog, link.href);
  await expect(dialog.getByRole("button", { name: "Remove imported pin" })).toBeVisible();
  await save.click();
  await expect(warning).toBeVisible();
  await importLink(dialog, link.href);
  await expect(dialog.getByText("Pin ready.", { exact: true })).toBeVisible();
  await expect(warning).toBeHidden();
  rejectNext = true;
  await save.click();
  await expect(warning).toBeVisible();
  await dialog.getByRole("button", { name: "Remove imported pin" }).click();
  await expect(warning).toBeHidden();
  await saved(dialog, "stores");
  expect(await record("stores", "Recovered Link Store")).toMatchObject({ latitude: null, longitude: null });
});

test("identifies a link with place details but no usable pin", async ({ page }) => {
  const dialog = await add(page, "stores");
  const link = new URL(apple);
  link.searchParams.delete("coordinate");
  await importLink(dialog, link.href);
  await expect(dialog.getByLabel("City", { exact: true })).toHaveValue("Brooklyn");
  await expect(dialog.getByText("This link didn’t provide a usable pin.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "View pin" })).toHaveCount(0);
});

for (const resource of ["stores", "cooperages", "distilleries", "companies"] as const) {
  test(`puts maps import below the country-aware place fields in the ${nameOf[resource]} popup`, async ({ page }) => {
    const dialog = await add(page, resource);
    if (resource === "cooperages" || resource === "companies") {
      await expect(dialog.getByLabel("City", { exact: true })).toHaveCount(0);
      await expect(dialog.getByLabel("Paste a maps link")).toHaveCount(0);
      await dialog.getByRole("button", { name: "Place", exact: true }).click();
    }
    const place = dialog.getByRole("group", { name: "Place", exact: true });
    const country = place.getByLabel("Country", { exact: true });
    const link = place.getByLabel("Paste a maps link");
    await expect(place.getByLabel("City", { exact: true })).toBeVisible();
    await expect(link).toBeVisible();
    await expect(dialog.getByLabel("State", { exact: true })).toBeVisible();
    expect((await link.boundingBox())!.y).toBeGreaterThan((await country.boundingBox())!.y);
    await country.fill("Canada");
    await expect(dialog.getByLabel("Region", { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("State", { exact: true })).toHaveCount(0);
    await dialog.getByLabel("Region", { exact: true }).fill("Ontario");
    await country.fill("Japan");
    await expect(dialog.getByLabel("Prefecture", { exact: true })).toHaveValue("Ontario");
  });
}
