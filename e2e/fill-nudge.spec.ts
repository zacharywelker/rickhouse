import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { composerPanel, assertDisposableDatabase, journalSql, seedJournal } from "./support/journal";

// "How much is left?" starts in the Journal writing area: a new pour on an owned bottle, until the dial is moved.
const PROMPT = "How much is left?";

test.describe.configure({ mode: "serial" });

test.describe("How much is left? in the Journal", () => {
  let page: Page;
  let bottleId: number;
  let killedId: number;
  let tastingId: number;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.7", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    bottleId = (await journalSql((sql) => sql<{ id: number }[]>`SELECT id FROM bottles WHERE is_single_barrel ORDER BY id LIMIT 1`))[0]!.id;
    // A finished bottle of the same label as the single barrel.
    killedId = (await journalSql((sql) => sql<{ id: number }[]>`
      INSERT INTO bottles (owner_id, expression_id, release_id, status, fill_pct, is_open)
      SELECT owner_id, expression_id, release_id, 'killed', 0, true FROM bottles WHERE id = ${bottleId} RETURNING id`))[0]!.id;
    tastingId = (await journalSql((sql) => sql<{ id: number }[]>`SELECT id FROM tasting_notes WHERE overall = 'Overall 0'`))[0]!.id;
    page = await (await browser.newContext({ baseURL })).newPage();
    await signIn(page);
  });

  test.afterAll(async () => { await page.context().close(); });

  const panel = () => composerPanel(page);
  const dial = () => panel().getByRole("slider", { name: /Fill level/ });
  const prompt = () => panel().getByText(PROMPT);
  const level = () => journalSql((sql) => sql<{ fill_pct: number }[]>`SELECT fill_pct FROM bottles WHERE id = ${bottleId}`.then((rows) => rows[0]!.fill_pct));

  async function pour(id = bottleId) {
    await page.goto(`/journal?pour=${id}`);
    await expect(panel().getByTestId("bottle-chip")).toBeVisible();
  }
  async function write(text: string) {
    await panel().getByRole("button", { name: "+ Nose", exact: true }).click();
    await panel().getByRole("textbox", { name: "Nose" }).fill(text);
  }
  const save = () => panel().getByRole("button", { name: "Save pour", exact: true });

  test("a new pour on an owned bottle asks how much is left, and suggests no level", async () => {
    await pour();
    await expect(prompt()).toBeVisible();
    await expect(panel().getByTestId("fill-caption")).toHaveCount(0);
  });

  test("moving the dial dismisses the prompt, and the level saves with the pour", async () => {
    await pour();
    await dial().focus();
    await page.keyboard.press("ArrowDown");
    await expect(prompt()).toBeHidden();
    await write("Baking spice.");
    await save().click();
    await expect(panel().getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    expect(await level()).toBeLessThan(100);
  });

  test("a new pour after saving asks again", async () => {
    await pour();
    await expect(prompt()).toBeVisible();
  });

  test("pressing the dial where it already is leaves the prompt up", async () => {
    await journalSql((sql) => sql`UPDATE bottles SET fill_pct = 100, is_open = false, date_opened = NULL WHERE id = ${bottleId}`);
    await pour();
    await dial().focus();
    await page.keyboard.press("End"); // already full: no change
    await expect(dial()).toHaveAttribute("aria-valuenow", "100");
    await expect(prompt()).toBeVisible();
  });

  test("Done dismisses the prompt and leaves the level alone", async () => {
    await pour();
    const before = await dial().getAttribute("aria-valuenow");
    await panel().getByRole("button", { name: "Done", exact: true }).click();
    await expect(prompt()).toBeHidden();
    await expect(dial()).toHaveAttribute("aria-valuenow", before!);
  });

  test("Elsewhere is not asked", async () => {
    await pour();
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
    await expect(dial()).toHaveCount(0);
    await expect(prompt()).toBeHidden();
  });

  test("editing an existing tasting does not ask", async () => {
    await page.goto(`/journal?sel=${tastingId}`);
    await page.getByTestId("pane").getByRole("button", { name: "Edit tasting" }).click();
    await expect(panel().getByRole("heading", { level: 2 })).toHaveText(/^Editing /);
    await expect(dial()).toBeVisible();
    await expect(prompt()).toBeHidden();
  });

  test("choosing a bottle again asks again after Done", async () => {
    await pour();
    await panel().getByRole("button", { name: "Done", exact: true }).click();
    await expect(prompt()).toBeHidden();
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
    await expect(dial()).toHaveCount(0);
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option").first().click();
    await expect(prompt()).toBeVisible();
  });

  test("a killed bottle is not asked either", async () => {
    await page.goto(`/journal?pour=${killedId}`);
    // A pour for a bottle that is not on the shelf preselects nothing (a tasting never lands on another bottle silently), so there is no chip to wait for: the empty label search being ready is the signal that the page settled.
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toBeVisible();
    await expect(panel().getByTestId("bottle-chip")).toHaveCount(0);
    await expect(dial()).toHaveCount(0);
    await expect(prompt()).toBeHidden();
  });
});
