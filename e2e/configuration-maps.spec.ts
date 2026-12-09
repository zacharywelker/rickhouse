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
  await dialog.getByLabel("City").fill(city);
  await dialog.getByLabel("State").fill("KY");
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
