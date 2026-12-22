import { expect, test, type Page, type Route } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";

/** Opens the seeded Pursuit bottle. */
/** The yellow opened tape in the Your Bottle column (the journal pane has its own). */
const tape = (page: Page) => page.locator(".fg-ownership").getByTestId("opened-tape");
// By attribute, not role: an open confirmation dialog hides the page from role queries.
const segment = (page: Page, name: "Sealed" | "Open" | "Finished") => page.locator('[role="group"][aria-label="Bottle status"] button', { hasText: name });
const TAPE_TEXT = /^Opened [A-Z][a-z]{2} \d{1,2}$/;
/** Top edges of the dial and of the price, to prove a status change moves neither. */
const tops = async (page: Page) => ({
  dial: (await page.getByRole("slider", { name: "Fill level" }).boundingBox())!.y,
  price: (await page.locator(".fg-paid").boundingBox())!.y,
});

async function openSeededBottle(page: Page) {
  await page.goto("/bottles");
  await page.getByRole("link", { name: /Double Oak Spirit/ }).first().click();
  await expect(page).toHaveURL(/\/bottles\/\d+$/);
}

/** Adds a new Pursuit bottle, so a test does not depend on another's outcome. */
async function addFreshBottle(page: Page) {
  await page.goto("/bottles/new");
  await page.getByRole("combobox", { name: "Label" }).click();
  await page.locator("[cmdk-input]").fill("Double Oak");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').first().click();
  await page.getByRole("button", { name: "Add bottle" }).click();
  await expect(page).toHaveURL(/\/bottles\/\d+$/);
}

/**
 * Taps the dial where the needle would point for `pct`. The dial snaps to the
 * nearest 5% tick, so a point a little off still lands on that tick.
 */
async function tapDial(page: Page, pct: number) {
  const box = await page.getByRole("slider", { name: "Fill level" }).boundingBox();
  if (!box) throw new Error("the dial is not on the page");
  // The hub sits 62/72 of the way down the 120x72 viewBox; the arc is 48/72 of the height out from it.
  const hubX = box.x + box.width / 2;
  const hubY = box.y + (box.height * 62) / 72;
  const r = (box.height * 36) / 72;
  const angle = Math.PI - (pct / 100) * Math.PI;
  await page.mouse.click(hubX + Math.cos(angle) * r, hubY - Math.sin(angle) * r);
}

// Specs create real rows; start each file from the seeded baseline.
test.beforeAll(resetDatabase);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("the gauge is a real slider, not just a picture", async ({ page }) => {
  await openSeededBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await expect(gauge).toBeVisible();
  await expect(gauge).toHaveAttribute("aria-valuemin", "0");
  await expect(gauge).toHaveAttribute("aria-valuemax", "100");
  // The seeded bottle is unopened, so the dial is sealed: hatched, no needle, no level to read yet.
  await expect(gauge).toHaveAttribute("aria-valuetext", "Sealed");
});

test("the gauge can be poured with the keyboard and the level sticks", async ({ page }) => {
  await openSeededBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });

  await gauge.focus();
  await expect(gauge).toHaveAttribute("aria-valuenow", "100");

  // Shift+Arrow moves a quarter; an arrow moves one 5% tick.
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(gauge).toHaveAttribute("aria-valuenow", "50");

  await page.keyboard.press("ArrowDown");
  await expect(gauge).toHaveAttribute("aria-valuenow", "45");

  // It is written through to the database, not just held in the page.
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "45");
  // 45% reads in the half band.
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Half full");
});

test("tapping the dial lands on the tick, not just a quick state", async ({ page }) => {
  await openSeededBottle(page);
  await tapDial(page, 55);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await expect(gauge).toHaveAttribute("aria-valuenow", "55");
  await expect(gauge).toHaveAttribute("aria-valuetext", "Half full");

  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Half full");
});

test("moving a sealed dial opens the bottle", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await expect(gauge).toHaveAttribute("aria-valuetext", "Sealed");
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();

  await tapDial(page, 50);
  await expect(gauge).toHaveAttribute("aria-valuetext", "Half full");
  await expect(page.getByLabel("Opened", { exact: true })).toBeChecked({ timeout: 10000 });
});

test("a level that fails to save goes back to the saved one and says so", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  // Server actions are POSTs carrying a Next-Action header; dropping them is the network going away.
  await page.route("**/bottles/*", (route) =>
    route.request().headers()["next-action"] ? route.abort() : route.continue(),
  );

  await gauge.focus();
  await page.keyboard.press("ArrowDown");
  await expect(gauge).toHaveAttribute("aria-valuenow", "95");
  await expect(page.getByText("Couldn't save the level")).toBeVisible({ timeout: 10000 });
  await expect(gauge).toHaveAttribute("aria-valuenow", "100");
  await expect(gauge).toHaveAttribute("aria-valuetext", "Sealed");
});

test("pressing End on a sealed bottle leaves it sealed", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("End");
  await page.waitForTimeout(800);
  await expect(gauge).toHaveAttribute("aria-valuetext", "Sealed");
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();
});

test("pressing Home again after leaving a bottle empty does not ask a second time", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Home");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: "Leave it empty" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await gauge.focus();
  await page.keyboard.press("Home");
  await page.waitForTimeout(1200);
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("unticking Opened on a full bottle seals it again", async ({ page }) => {
  await addFreshBottle(page);
  const opened = page.getByLabel("Opened", { exact: true });
  await segment(page, "Open").click();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Full");

  await segment(page, "Sealed").click();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Sealed");
  await expect(opened).not.toBeChecked();

  // The dial answers before the save does, and the seal queues behind the open request: wait for both.
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Sealed");
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();
});

test("unticking Opened on a half-full bottle asks, and sealing puts it back to full", async ({ page }) => {
  await addFreshBottle(page);
  await tapDial(page, 50);
  const opened = page.getByLabel("Opened", { exact: true });
  await expect(opened).toBeChecked({ timeout: 10000 });
  await page.waitForTimeout(1200);

  await segment(page, "Sealed").click();
  const prompt = page.getByRole("dialog");
  await expect(prompt).toContainText("Mark it sealed?");
  await page.getByRole("button", { name: "Mark it sealed" }).click();
  await expect(prompt).toBeHidden();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Sealed");

  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Sealed");
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();
});

test("a seal request that never reaches the server puts the bottle back and says so", async ({ page }) => {
  await addFreshBottle(page);
  await tapDial(page, 50);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  const opened = page.getByLabel("Opened", { exact: true });
  await expect(opened).toBeChecked({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await expect(gauge).toHaveAttribute("aria-valuenow", "50");

  await segment(page, "Sealed").click();
  await expect(page.getByRole("dialog")).toContainText("Mark it sealed?");
  // Dropping the server-action POST is the network going away: the promise rejects instead of returning { ok: false }.
  await page.route("**/bottles/*", (route) =>
    route.request().headers()["next-action"] ? route.abort() : route.continue(),
  );
  await page.getByRole("button", { name: "Mark it sealed" }).click();

  await expect(page.getByText("Couldn't mark it sealed")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(gauge).toHaveAttribute("aria-valuenow", "50");
  await expect(opened).toBeChecked();
});

test("choosing to keep it open leaves the level and the tick alone", async ({ page }) => {
  await addFreshBottle(page);
  await tapDial(page, 50);
  const opened = page.getByLabel("Opened", { exact: true });
  await expect(opened).toBeChecked({ timeout: 10000 });
  await page.waitForTimeout(1200);

  await segment(page, "Sealed").click();
  await page.getByRole("button", { name: "Keep it open" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(opened).toBeChecked();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuetext", "Half full");
});

test("opening a bottle stamps the date", async ({ page }) => {
  await openSeededBottle(page);
  await segment(page, "Open").click();

  // Wait for the stamped date, not for the pressed segment: the date only shows once the write has landed.
  await expect(tape(page)).toHaveText(TAPE_TEXT);

  await page.reload();
  await expect(segment(page, "Open")).toHaveAttribute("aria-pressed", "true");
  await expect(tape(page)).toHaveText(TAPE_TEXT);
});

test("the tape's calendar can say the date is unknown, and the bottle stays open", async ({ page }) => {
  await addFreshBottle(page);
  await segment(page, "Open").click();
  await expect(tape(page)).toHaveText(TAPE_TEXT);

  await tape(page).click();
  await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Date unknown" }).click();
  await expect(tape(page)).toHaveText("Opened");
  await page.reload();
  await expect(segment(page, "Open")).toHaveAttribute("aria-pressed", "true");
  await expect(tape(page)).toHaveText("Opened");

  await tape(page).click();
  await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Today" }).click();
  await expect(tape(page)).toHaveText(TAPE_TEXT);
});

test("the tape's Mark sealed on a half-full bottle asks, then closes it at full", async ({ page }) => {
  await addFreshBottle(page);
  await tapDial(page, 50);
  // The open dialog hides the page from the accessibility tree, so find the dial by attribute.
  const gauge = page.locator('[role="slider"][aria-label="Fill level"]');
  await expect(gauge).toHaveAttribute("aria-valuenow", "50");
  // Pouring opens a sealed bottle and stamps today.
  await expect(tape(page)).toHaveText(TAPE_TEXT, { timeout: 10000 });
  await page.waitForTimeout(1200);

  await tape(page).click();
  await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Mark sealed" }).click();
  await expect(page.getByRole("dialog")).toContainText("Mark it sealed?");
  await expect(gauge).toHaveAttribute("aria-valuenow", "50");
  await page.getByRole("button", { name: "Mark it sealed" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.reload();
  await expect(segment(page, "Sealed")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "100");
});

// Your Bottle cluster: status segments, tape, and a dial that does not move.
test("Sealed on a 60% bottle asks first and leaves the level alone until confirmed", async ({ page }) => {
  await addFreshBottle(page);
  await tapDial(page, 60);
  // The open dialog hides the page from the accessibility tree, so find the dial by attribute.
  const gauge = page.locator('[role="slider"][aria-label="Fill level"]');
  await expect(tape(page)).toHaveText(TAPE_TEXT, { timeout: 10000 });
  await page.waitForTimeout(1200);

  await segment(page, "Sealed").click();
  const prompt = page.getByRole("dialog");
  await expect(prompt).toContainText("Mark it sealed?");
  await expect(gauge).toHaveAttribute("aria-valuenow", "60");
  await expect(segment(page, "Open")).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Mark it sealed" }).click();
  await expect(prompt).toBeHidden();
  await expect(segment(page, "Sealed")).toHaveAttribute("aria-pressed", "true");
  await expect(gauge).toHaveAttribute("aria-valuenow", "100");
});

test("Open on a sealed bottle stamps today and shows the tape", async ({ page }) => {
  await addFreshBottle(page);
  await expect(segment(page, "Sealed")).toHaveAttribute("aria-pressed", "true");
  await expect(tape(page)).toHaveCount(0);

  await segment(page, "Open").click();
  await expect(segment(page, "Open")).toHaveAttribute("aria-pressed", "true");
  await expect(tape(page)).toHaveText(TAPE_TEXT);
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "100");
});

test("Finished on a part-full bottle asks 'Mark it finished?', says the level goes to empty, and keeps Cancel", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(gauge).toHaveAttribute("aria-valuenow", "75");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await segment(page, "Finished").click();
  const prompt = page.getByRole("dialog");
  await expect(prompt).toContainText("Mark it finished?");
  await expect(prompt).toContainText("sets the level to empty");
  await expect(prompt).not.toContainText("That one\u2019s empty");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(prompt).toBeHidden();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "false");
  await expect(gauge).toHaveAttribute("aria-valuenow", "75");

  await segment(page, "Finished").click();
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(prompt).toBeHidden();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  await expect(gauge).toHaveAttribute("aria-valuenow", "0");
});

test("Finished on a bottle already at empty keeps the empty wording", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Home");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: "Leave it empty" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await segment(page, "Finished").click();
  const prompt = page.getByRole("dialog");
  await expect(prompt).toContainText("That one\u2019s empty. Mark it killed?");
  await expect(prompt).not.toContainText("Mark it finished?");
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
});

test("on a finished bottle Sealed and Open read as off and change nothing", async ({ page }) => {
  await addFreshBottle(page);
  await segment(page, "Finished").click();
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");

  for (const name of ["Sealed", "Open"] as const) {
    await expect(segment(page, name)).toHaveAttribute("aria-disabled", "true");
    // Forced: Playwright will not click an aria-disabled button, and a person can.
    await segment(page, name).click({ force: true });
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  await expect(segment(page, "Sealed")).toHaveAttribute("aria-pressed", "false");
  await expect(segment(page, "Open")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "0");
  // Nothing was written: the page reads the same after a reload.
  await page.reload();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  await expect(segment(page, "Open")).toHaveAttribute("aria-pressed", "false");
  await expect(segment(page, "Sealed")).toHaveAttribute("aria-disabled", "true");
});

test("sealing, opening and finishing move neither the dial nor the price", async ({ page }) => {
  await addFreshBottle(page);
  const before = await tops(page);

  await segment(page, "Open").click();
  await expect(tape(page)).toHaveText(TAPE_TEXT);
  expect(await tops(page)).toEqual(before);

  await segment(page, "Sealed").click();
  await expect(segment(page, "Sealed")).toHaveAttribute("aria-pressed", "true");
  expect(await tops(page)).toEqual(before);

  await segment(page, "Finished").click();
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  expect(await tops(page)).toEqual(before);
});

test("the tape opens its calendar inside the column", async ({ page }) => {
  await addFreshBottle(page);
  await segment(page, "Open").click();
  await expect(tape(page)).toHaveText(TAPE_TEXT);
  await tape(page).click();

  const calendar = page.getByRole("dialog", { name: /Calendar for Opened/ });
  await expect(calendar).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Date unknown" })).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Mark sealed" })).toBeVisible();
  const [column, box] = [await page.locator(".fg-sidebar").boundingBox(), await calendar.boundingBox()];
  expect(box!.x).toBeGreaterThanOrEqual(column!.x - 1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(column!.x + column!.width + 1);
});

test("emptying a bottle offers to mark it killed", async ({ page }) => {
  await openSeededBottle(page);
  const id = page.url().match(/\/bottles\/(\d+)$/)![1];
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Home");
  await expect(gauge).toHaveAttribute("aria-valuenow", "0");

  const prompt = page.getByRole("dialog");
  await expect(prompt).toBeVisible({ timeout: 10000 });
  await expect(prompt).toContainText("Mark it killed?");

  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(prompt).toBeHidden();
  await expect(page.getByRole("definition").filter({ hasText: "Killed" })).toBeVisible();

  // And the grid agrees: off the shelf by default, still there as history.
  // Other tests leave killed bottles behind, so look at this bottle's own row.
  const mine = (page: Page) => page.getByRole("row").filter({ has: page.locator(`a[href="/bottles/${id}"]`) });
  await page.goto("/bottles");
  await expect(page.getByRole("cell", { name: "Killed", exact: true })).toHaveCount(0);
  await expect(mine(page)).toHaveCount(0);
  await page.goto("/bottles?status=all");
  await expect(mine(page).getByRole("cell", { name: "Killed", exact: true })).toBeVisible();
});

test("declining the prompt leaves the bottle empty but alive", async ({ page }) => {
  await addFreshBottle(page);

  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Home");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "Leave it empty" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "0");
  await expect(page.getByRole("definition").filter({ hasText: "Killed" })).toHaveCount(0);
});

test("the tape saves a specific past date picked from its calendar", async ({ page }) => {
  await addFreshBottle(page);
  await segment(page, "Open").click();
  await expect(tape(page)).toHaveText(TAPE_TEXT);

  const back = new Date();
  back.setDate(1);
  back.setMonth(back.getMonth() - 1);
  const iso = `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, "0")}-14`;
  const label = `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][back.getMonth()]} 14`;

  await tape(page).click();
  const calendar = page.getByRole("dialog", { name: /Calendar for Opened/ });
  await calendar.getByRole("button", { name: "Previous month" }).click();
  await calendar.getByRole("button", { name: iso }).click();
  await expect(tape(page)).toHaveText(`Opened ${label}`);
  await page.reload();
  await expect(tape(page)).toHaveText(`Opened ${label}`);
});

test("editing the killed date stays inside the dial's width", async ({ page }) => {
  await addFreshBottle(page);
  await page.locator('[role="slider"][aria-label="Fill level"]').focus();
  await page.keyboard.press("Home");
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "Killed" })).toBeVisible();

  await page.getByRole("button", { name: /^Change the killed date/ }).click();
  const input = page.locator("#date-dateKilled");
  await expect(input).toBeVisible();
  const [dial, field] = [await page.getByRole("slider", { name: "Fill level" }).boundingBox(), await input.boundingBox()];
  expect(field!.x).toBeGreaterThanOrEqual(dial!.x - 1);
  expect(field!.x + field!.width).toBeLessThanOrEqual(dial!.x + dial!.width + 1);
});

test("finishing right after moving the dial leaves the bottle killed at empty, not at the level the dial was moved to", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  // Inside the 400 ms write debounce: move the dial, ask to finish, confirm.
  await page.keyboard.press("Shift+ArrowLeft");
  await segment(page, "Finished").click();
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  // Let any stray write land before looking at what was stored.
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "0");
});

test("closing the Finished question while the kill is still on its way does not put the old level back afterwards", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await segment(page, "Finished").click();
  // Hold every server action from here on (the kill, and any level write a dismissal wrongly re-arms), then let them through in order.
  const held: Route[] = [];
  await page.route("**/*", (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) held.push(route);
    else void route.fallback();
  });
  await page.getByRole("button", { name: "Mark killed" }).click();
  await expect.poll(() => held.length).toBe(1);
  await page.getByRole("button", { name: "Close" }).click();
  // Past the 400 ms debounce a re-armed write would be on the wire by now.
  await page.waitForTimeout(1000);
  for (const route of held) await route.fulfill({ response: await route.fetch() });
  await page.unroute("**/*");
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "0");
});

test("cancelling the Finished question still saves the level the dial was moved to", async ({ page }) => {
  await addFreshBottle(page);
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await segment(page, "Finished").click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The re-armed write waits out its debounce; reloading sooner would drop it.
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "75");
  await expect(segment(page, "Finished")).toHaveAttribute("aria-pressed", "false");
});
