import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { leftBlank, missingRow, seedMissingField, setDistilleryPlace } from "./support/housekeeping-missing";
import { assertThrowawayDatabase } from "./support/tournament-field";

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  await seedMissingField();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

// Every row of a pill on one page, whatever the example data adds.
const ALL = "mp=48";
const section = (page: Page) => page.getByRole("region", { name: "Missing details" });
const row = (page: Page, name: string, what: RegExp) => section(page).getByRole("group", { name: new RegExp(`^${name}: ${what.source}`) });
const location = (page: Page, name: string) => row(page, name, /no location/);
const notice = (page: Page, text: string | RegExp) => section(page).getByRole("status").filter({ hasText: text });
const tab = (page: Page, name: RegExp) => section(page).getByRole("navigation", { name: "Kinds of record with missing details" }).getByRole("link", { name });
const pill = (page: Page, name: RegExp) => section(page).getByRole("navigation", { name: "What is missing" }).getByRole("link", { name });

test("the Location pill lists distilleries with no place, and not placed, placeholder or number-only ones", async ({ page }) => {
  await page.goto(`/housekeeping?${ALL}`);
  await expect(location(page, "Ms Dist 01")).toBeVisible();
  await expect(location(page, "Ms Highland")).toBeVisible(); // Scotland has no DSP/NOM, but it still has no place
  await expect(location(page, "Ms Placed")).toHaveCount(0);
  await expect(location(page, "Ms Nodsp")).toHaveCount(0);
  await expect(location(page, "Ms Mystery")).toHaveCount(0);
  await expect(page.getByText(/records are missing details/)).toBeVisible();
  await expect(pill(page, /^Location/)).toHaveAttribute("aria-current", "page");
});

test("Enter in the state box saves the row, leaves a notice, and focus lands on the next row's first box", async ({ page }) => {
  await page.goto(`/housekeeping?${ALL}`);
  await location(page, "Ms Dist 01").getByLabel("City for Ms Dist 01").fill("Frankfort");
  await location(page, "Ms Dist 01").getByLabel("State for Ms Dist 01").fill("ky");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Ms Dist 01”/)).toBeVisible();
  await expect(page.getByLabel("City for Ms Dist 02")).toBeFocused();
  await expect(location(page, "Ms Dist 01")).toHaveCount(0);
  const saved = await missingRow("distilleries", "Ms Dist 01");
  expect(saved).toMatchObject({ city: "Frankfort", state: "Kentucky", country: "USA" });
});

test("a DSP number saves with the rest of the distillery untouched, and a Mexican one asks for a NOM number", async ({ page }) => {
  await page.goto(`/housekeeping?mf=registry&${ALL}`);
  const nodsp = row(page, "Ms Nodsp", /no DSP or NOM number/);
  await nodsp.getByLabel("DSP number for Ms Nodsp").fill("DSP-KY-2");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Ms Nodsp”/)).toBeVisible();
  expect(await missingRow("distilleries", "Ms Nodsp")).toMatchObject({ dsp_number: "DSP-KY-2", city: "Bardstown", state: "Kentucky", country: "USA" });

  const tequila = row(page, "Ms Tequila", /no DSP or NOM number/);
  await expect(tequila.getByLabel("NOM number for Ms Tequila")).toBeVisible();
  await tequila.getByLabel("NOM number for Ms Tequila").fill("1479");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Ms Tequila”/)).toBeVisible();
  expect(await missingRow("distilleries", "Ms Tequila")).toMatchObject({ nom_number: "1479", country: "Mexico", city: "Tequila" });
  // A Scottish distillery and a placeholder are never asked for a number.
  await expect(row(page, "Ms Highland", /no DSP or NOM number/)).toHaveCount(0);
  await expect(row(page, "Ms Mystery", /no DSP or NOM number/)).toHaveCount(0);
});

test("choosing a finish type keeps its notes, and Leave as Other stops listing it for good", async ({ page }) => {
  await page.goto(`/housekeeping?mt=finishes&${ALL}`);
  await expect(section(page).getByRole("navigation", { name: "What is missing" })).toHaveCount(0);
  const fin1 = row(page, "Ms Fin 1", /type not set/);
  await fin1.getByLabel("Type for Ms Fin 1").selectOption("wine");
  await fin1.getByRole("button", { name: "Save" }).click();
  await expect(notice(page, /Saved “Ms Fin 1”/)).toBeVisible();
  expect(await missingRow("finishes", "Ms Fin 1")).toMatchObject({ finish_type: "wine", notes: "Toasted" });

  await row(page, "Ms Fin 2", /type not set/).getByRole("button", { name: "Leave as Other" }).click();
  await expect(notice(page, /Left “Ms Fin 2” as it is/)).toBeVisible();
  await page.reload();
  await expect(row(page, "Ms Fin 2", /type not set/)).toHaveCount(0);
  await expect(row(page, "Ms Fin 3", /type not set/)).toBeVisible();
  expect(await leftBlank("finishes", "type")).toBe(1);
  expect(await missingRow("finishes", "Ms Fin 2")).toMatchObject({ finish_type: "other" });
});

test("Enter on the finish type picker saves the row, like every other box", async ({ page }) => {
  await page.goto(`/housekeeping?mt=finishes&${ALL}`);
  const fin3 = row(page, "Ms Fin 3", /type not set/);
  const picker = fin3.getByLabel("Type for Ms Fin 3");
  await picker.focus();
  await picker.selectOption("beer");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Ms Fin 3”/)).toBeVisible();
  expect(await missingRow("finishes", "Ms Fin 3")).toMatchObject({ finish_type: "beer" });
});

test("a store's place keeps its link and notes, and It's online takes it off the list", async ({ page }) => {
  await page.goto(`/housekeeping?mt=stores&${ALL}`);
  const store1 = row(page, "Ms Store 1", /no location/);
  await store1.getByLabel("City for Ms Store 1").fill("Chicago");
  await store1.getByLabel("State for Ms Store 1").fill("IL");
  await page.keyboard.press("Enter");
  await expect(notice(page, /Saved “Ms Store 1”/)).toBeVisible();
  expect(await missingRow("stores", "Ms Store 1")).toMatchObject({ city: "Chicago", state: "Illinois", url: "https://example.com", notes: "Back room" });

  await row(page, "Ms Store 2", /no location/).getByRole("button", { name: "It’s online" }).click();
  await expect(notice(page, /Saved “Ms Store 2”/)).toBeVisible();
  expect(await missingRow("stores", "Ms Store 2")).toMatchObject({ is_online: true });
  await page.reload();
  await expect(row(page, "Ms Store 2", /no location/)).toHaveCount(0);
  await expect(row(page, "Ms Web", /no location/)).toHaveCount(0); // already online
});

test("Leave blank is gone after a reload, for that pill only", async ({ page }) => {
  await page.goto(`/housekeeping?${ALL}`);
  await location(page, "Ms Dist 03").getByRole("button", { name: "Leave blank" }).click();
  await expect(notice(page, /Left “Ms Dist 03” as it is/)).toBeVisible();
  await page.reload();
  await expect(location(page, "Ms Dist 03")).toHaveCount(0);
  // It still lacks a DSP number, which the owner did not say was fine.
  await page.goto(`/housekeeping?mf=registry&${ALL}`);
  await expect(row(page, "Ms Dist 03", /no DSP or NOM number/)).toBeVisible();
  expect(await leftBlank("distilleries", "location")).toBe(1);
});

test("a page that is out of date cannot write over a value entered since", async ({ page }) => {
  await page.goto(`/housekeeping?${ALL}`);
  await setDistilleryPlace("Ms Dist 04", "Louisville"); // as another tab or the admin form might
  const stale = location(page, "Ms Dist 04");
  await stale.getByLabel("City for Ms Dist 04").fill("Somewhere Else");
  await stale.getByLabel("State for Ms Dist 04").fill("TX");
  await page.keyboard.press("Enter");
  await expect(stale.getByRole("alert")).toContainText("filled in since this page loaded");
  expect(await missingRow("distilleries", "Ms Dist 04")).toMatchObject({ city: "Louisville", state: null });
});

test("an empty save says what to enter and keeps the row", async ({ page }) => {
  await page.goto(`/housekeeping?${ALL}`);
  const target = location(page, "Ms Dist 05");
  await target.getByRole("button", { name: "Save" }).click();
  await expect(target.getByRole("alert")).toContainText("Enter a city or a state");
  await expect(target).toBeVisible();
  expect(await missingRow("distilleries", "Ms Dist 05")).toMatchObject({ city: null });
});

test("the section pages by its own window, and a link in another section keeps its place", async ({ page }) => {
  // The DSP / NOM pill: earlier tests used up most of Location, but every Ms Dist row still lacks a number.
  await page.goto("/housekeeping?mf=registry&mp=8");
  await expect(section(page).getByText(/^1–8 of \d+$/)).toBeVisible();
  await section(page).getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/mo=8/);
  await expect(page).toHaveURL(/mf=registry/);
  await expect(section(page).getByText(/^9–\d+ of \d+$/)).toBeVisible();
  // Another section's tab keeps this one's place.
  await page.getByRole("navigation", { name: "What needs a photo" }).getByRole("link", { name: /^Vintages/ }).click();
  await expect(page).toHaveURL(/tab=vintages/);
  await expect(page).toHaveURL(/mo=8/);
  // Changing this section's tab starts it over without touching the others.
  await tab(page, /^Finishes/).click();
  await expect(page).toHaveURL(/mt=finishes/);
  await expect(page).toHaveURL(/tab=vintages/);
  await expect(page).not.toHaveURL(/mo=/);
});
