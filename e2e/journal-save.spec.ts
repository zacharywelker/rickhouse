import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { POUR_TITLE, composerPanel, assertDisposableDatabase, journalSql, seedJournal } from "./support/journal";

// One browser page signed in once for every check: each sign-in and page load is costly on the shared host.
// The checks build on each other's database changes, so the order matters: the open Standard bottle of "Review Focus 1" is left
// alone until the last test kills it.
test.describe.configure({ mode: "serial" });

type Bottle = { id: number; fill_pct: number; is_open: boolean; date_opened: string | null; status: string };

test.describe("Journal save, fill dial and opened tape", () => {
  let page: Page;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.3", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    page = await (await browser.newContext({ baseURL })).newPage();
    await signIn(page);
  });

  test.afterAll(async () => { await page.context().close(); });

  const panel = () => composerPanel(page);
  const search = () => panel().getByRole("combobox", { name: "Search labels" });
  const save = () => panel().getByRole("button", { name: /Save pour|Saving/ });
  const dial = () => panel().getByRole("slider", { name: /Fill level/ });
  const caption = () => panel().getByTestId("fill-caption");
  const reset = () => panel().getByRole("button", { name: "Reset" });
  const tape = () => panel().getByTestId("opened-tape");
  const status = () => panel().getByRole("status").filter({ hasText: /\S/ });
  const alert = () => panel().getByRole("alert");

  async function pick(label: string, variant?: string) {
    await page.goto("/journal");
    await search().fill("review");
    await panel().getByRole("option", { name: new RegExp(label) }).click();
    if (variant) await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: new RegExp(variant) }).click();
    await expect(save()).toBeEnabled();
  }
  const bottle = (label: string, nth: number) => journalSql((sql) => sql<Bottle[]>`
    SELECT b.id, b.fill_pct, b.is_open, b.date_opened::text, b.status FROM bottles b JOIN expressions e ON e.id = b.expression_id
    WHERE e.name = ${label} ORDER BY b.id OFFSET ${nth} LIMIT 1`.then((rows) => rows[0]!));
  const tastingCount = () => journalSql((sql) => sql<{ n: number }[]>`SELECT count(*)::int AS n FROM tasting_notes`.then((rows) => rows[0]!.n));

  test("saving a pour adds it at the top, updates the headline, resets the composer and selects the new row", async () => {
    await pick("Review Focus 1", "Standard");
    const before = await page.getByTestId("headline").innerText();
    const standard = await bottle("Review Focus 1", 0);
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("Saved from the e2e");
    await save().click();

    await expect(status()).toContainText("Saved");
    await expect(page.getByText("36 tastings")).toBeVisible();
    await expect(page.getByTestId("headline")).not.toHaveText(before);
    const newest = await journalSql((sql) => sql<{ id: number }[]>`SELECT id FROM tasting_notes WHERE overall = 'Saved from the e2e'`);
    expect(newest).toHaveLength(1);
    await expect(page).toHaveURL(new RegExp(`sel=${newest[0]!.id}`));
    const first = page.getByTestId("tasting-row").first();
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(first.getByTestId("row-label")).toHaveText("Copper Lantern Review Focus 1");
    // The composer is blank again, and a dial nobody touched wrote nothing to the bottle.
    await expect(search()).toBeVisible();
    await expect(panel().getByRole("heading", { name: POUR_TITLE })).toBeVisible();
    await expect(save()).toBeDisabled();
    expect(await bottle("Review Focus 1", 0)).toEqual(standard);
  });

  test("a sealed bottle's dial: moving it opens the bottle, shows words with Reset, and Save writes level and date", async () => {
    await pick("Review Focus 2");
    await expect(caption()).toHaveCount(0);
    await expect(tape()).toHaveCount(0);
    await dial().focus();
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(dial()).toHaveAttribute("aria-valuenow", "50");
    await expect(caption()).toContainText("Sealed → ½ full");
    await expect(reset()).toBeVisible();
    await expect(tape()).toHaveText(/^Opened [A-Z][a-z]{2} \d{1,2}$/);
    await expect(panel().getByText(/\d+\s*%/)).toHaveCount(0);
    await reset().click();
    await expect(caption()).toHaveCount(0);
    await expect(tape()).toHaveCount(0);
    await dial().press("Shift+ArrowLeft");
    await dial().press("Shift+ArrowLeft");
    await expect(caption()).toContainText("Sealed → ½ full");
    await save().click();
    await expect(status()).toContainText("Fill level: ½ full");
    const row = await bottle("Review Focus 2", 0);
    expect(row).toMatchObject({ fill_pct: 50, is_open: true });
    expect(row.date_opened).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("the opened tape: a calendar with Date unknown and Mark sealed (one click, undone by Reset)", async () => {
    await pick("Review Focus 1", "Standard");
    await expect(tape()).toHaveText("Opened");
    await tape().click();
    const calendar = page.getByRole("dialog", { name: /Calendar for Opened/ });
    await expect(calendar).toBeVisible();
    await expect(calendar.getByRole("button", { name: "Date unknown" })).toBeVisible();
    await expect(calendar.getByRole("button", { name: "Mark sealed" })).toBeVisible();
    await calendar.getByRole("button", { name: "Today" }).click();
    await expect(tape()).toHaveText(/^Opened [A-Z][a-z]{2} \d{1,2}$/);

    await tape().click();
    await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Date unknown" }).click();
    await expect(tape()).toHaveText("Opened");
    await expect(dial()).toBeVisible();

    await tape().click();
    await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Mark sealed" }).click();
    await expect(page.getByRole("dialog", { name: /Calendar for Opened/ })).toHaveCount(0);
    await expect(caption()).toContainText("½ full → Sealed");
    await expect(tape()).toHaveCount(0);
    await reset().click();
    await expect(caption()).toHaveCount(0);
    await expect(tape()).toHaveText("Opened");
    // Nothing was written.
    expect(await bottle("Review Focus 1", 0)).toMatchObject({ fill_pct: 60, is_open: true, date_opened: null });
  });

  test("a date picked on the tape is written on Save and nothing else changes", async () => {
    await pick("Review Focus 1", "Standard");
    await tape().click();
    const calendar = page.getByRole("dialog", { name: /Calendar for Opened/ });
    // The 2nd of last month, from the same clock the browser uses.
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() - 1, 2);
    const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-02`;
    await calendar.getByRole("button", { name: "Previous month" }).click();
    await calendar.getByRole("button", { name: iso }).click();
    await expect(tape()).toHaveText(`Opened ${target.toLocaleString("en-US", { month: "short" })} 2`);
    await save().click();
    await expect(status()).toContainText(`Opened: ${iso}`);
    expect(await bottle("Review Focus 1", 0)).toMatchObject({ fill_pct: 60, is_open: true, date_opened: iso });
  });

  test("a failed bottle step keeps the draft, says the pour was saved, and saving again edits it instead of adding another", async () => {
    await pick("Review Focus 1", "Standard");
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("Half saved");
    await tape().click();
    await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Mark sealed" }).click();
    // Another request changes the bottle before Save: a sold bottle cannot be marked sealed.
    const standard = await bottle("Review Focus 1", 0);
    await journalSql((sql) => sql`UPDATE bottles SET status = 'sold' WHERE id = ${standard.id}`);
    const before = await tastingCount();
    await save().click();
    await expect(alert()).toContainText("Your pour was saved, but the bottle could not be updated");
    await expect(panel().getByRole("textbox", { name: "Overall" })).toHaveValue("Half saved");
    await expect(caption()).toContainText("Sealed");
    expect(await tastingCount()).toBe(before + 1);
    await expect(page.getByText(`${before + 1} tastings`)).toBeVisible();

    await panel().getByRole("textbox", { name: "Overall" }).fill("Half saved, edited");
    await save().click();
    await expect(alert()).toContainText("Your pour was saved, but the bottle could not be updated");
    expect(await tastingCount()).toBe(before + 1);
    expect(await journalSql((sql) => sql<{ overall: string }[]>`SELECT overall FROM tasting_notes WHERE overall LIKE 'Half saved%'`))
      .toEqual([{ overall: "Half saved, edited" }]);
    // A half-saved pour can still be cancelled, with its own wording: only what is on screen is lost.
    await panel().getByRole("button", { name: "Cancel pour" }).click();
    const bar = panel().getByRole("alertdialog", { name: "Discard this pour" });
    await expect(bar).toContainText("Discard what is still on screen? Your pour was already saved.");
    await bar.getByRole("button", { name: "Keep writing" }).click();
    await expect(panel().getByRole("textbox", { name: "Overall" })).toHaveValue("Half saved, edited");
    await panel().getByRole("button", { name: "Cancel pour" }).click();
    await bar.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(search()).toBeVisible();
    expect(await tastingCount()).toBe(before + 1);
    await journalSql((sql) => sql`UPDATE bottles SET status = 'open' WHERE id = ${standard.id}`);
  });

  test("after a partial failure, choosing another bottle of the label and saving again moves that tasting instead of adding another", async () => {
    await pick("Review Focus 1", "Standard");
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("Moved on");
    await tape().click();
    await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Mark sealed" }).click();
    const standard = await bottle("Review Focus 1", 0);
    const binny = await bottle("Review Focus 1", 1);
    await journalSql((sql) => sql`UPDATE bottles SET status = 'sold' WHERE id = ${standard.id}`);
    const before = await tastingCount();
    await save().click();
    await expect(alert()).toContainText("Your pour was saved, but the bottle could not be updated");
    expect(await tastingCount()).toBe(before + 1);

    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Binny/ }).click();
    await save().click();
    await expect(status()).toContainText("Saved");
    expect(await tastingCount()).toBe(before + 1);
    expect(await journalSql((sql) => sql<{ bottle_id: number }[]>`SELECT bottle_id FROM tasting_notes WHERE overall = 'Moved on'`)).toEqual([{ bottle_id: binny.id }]);
    await journalSql((sql) => sql`UPDATE bottles SET status = 'open' WHERE id = ${standard.id}`);
  });

  test("a bottle deleted before Save is a tasting failure: the draft stays and nothing is added", async () => {
    await pick("Review Focus 1", "Binny");
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("Never saved");
    const binny = await bottle("Review Focus 1", 1);
    await journalSql((sql) => sql`DELETE FROM bottles WHERE id = ${binny.id}`);
    const before = await tastingCount();
    await save().click();
    await expect(alert()).toBeVisible();
    await expect(panel().getByRole("textbox", { name: "Overall" })).toHaveValue("Never saved");
    expect(await tastingCount()).toBe(before);
  });

  test("the composer is frozen while a save is in flight; a partial failure keeps the draft and savedId, even after choosing the same bottle again", async () => {
    await pick("Review Focus 1");
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await panel().getByRole("textbox", { name: "Overall" }).fill("Frozen draft");
    await tape().click();
    await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Mark sealed" }).click();
    const standard = await bottle("Review Focus 1", 0);
    await journalSql((sql) => sql`UPDATE bottles SET status = 'sold' WHERE id = ${standard.id}`);
    const before = await tastingCount();

    // Hold every server action response for two seconds.
    await page.route("**/journal**", async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((done) => setTimeout(done, 2000));
      await route.continue();
    });
    await save().click();
    await expect(save()).toHaveText("Saving…");
    await expect(panel().getByRole("textbox", { name: "Overall" })).toBeDisabled();
    await expect(panel().getByTestId("bottle-chip")).toBeDisabled();
    await expect(alert()).toContainText("Your pour was saved, but the bottle could not be updated");
    await expect(panel().getByRole("textbox", { name: "Overall" })).toHaveValue("Frozen draft");
    expect(await tastingCount()).toBe(before + 1);

    // Choosing the bottle that is already chosen changes nothing: Save again updates, never inserts.
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Standard/ }).click();
    await expect(panel().getByRole("textbox", { name: "Overall" })).toHaveValue("Frozen draft");
    await journalSql((sql) => sql`UPDATE bottles SET status = 'open' WHERE id = ${standard.id}`);
    await save().click();
    await expect(save()).toHaveText("Saving…");
    await expect(status()).toContainText("Saved");
    await expect(search()).toBeVisible();
    expect(await tastingCount()).toBe(before + 1);
    expect(await journalSql((sql) => sql<{ overall: string }[]>`SELECT overall FROM tasting_notes WHERE overall = 'Frozen draft'`)).toHaveLength(1);
    await page.unroute("**/journal**");
  });

  test("an empty bottle offers Mark it finished, and saving with it kills the bottle", async () => {
    // The other bottle was deleted by the previous check, so this one is chosen by itself.
    await pick("Review Focus 1");
    await expect(panel().getByRole("checkbox", { name: "Mark it finished" })).toHaveCount(0);
    await dial().focus();
    await page.keyboard.press("Home");
    await expect(caption()).toContainText("Sealed → Empty");
    const finished = panel().getByRole("checkbox", { name: "Mark it finished" });
    await finished.check();
    await save().click();
    await expect(status()).toContainText("Marked finished");
    expect(await bottle("Review Focus 1", 0)).toMatchObject({ fill_pct: 0, status: "killed" });
  });
});
