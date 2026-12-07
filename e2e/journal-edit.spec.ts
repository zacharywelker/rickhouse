import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertDisposableDatabase, journalSql, seedJournal } from "./support/journal";

// One browser page signed in once for every check. The checks build on each other's database changes, so the order matters:
// the open Standard bottle of "Review Focus 1" is sold in the second to last test, which then looks at a tasting of a bottle that is no longer owned.
// Seed (see seedJournal): tasting k is dated 5k days back and has overall "Overall k"; k % 3 === 0 is Review Focus 1 (an even k names its open
// Standard bottle, an odd k has no bottle), k % 3 === 1 is Review Focus 2, k % 3 === 2 is the rum label "Review Island" (11 pours).
test.describe.configure({ mode: "serial" });

type Tasting = { id: number; bottle_id: number | null; source: string; tasted_at: string | null; overall: string | null; nose: string | null; tasted_on: string };

test.describe("Journal edit, delete and the unsaved-draft prompt", () => {
  let page: Page;
  let ids: Record<number, number>;
  let pickBottle: number;
  let standardBottle: number;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    assertDisposableDatabase();
    await resetDatabase();
    await seedJournal();
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.18.250.4", origin: baseURL ?? "" } });
    await api.post("/api/auth/sign-in/username", { data: { username: "admin", password: PASSWORD }, timeout: 120_000 });
    for (const path of ["/bottles", "/journal"]) await api.get(path, { timeout: 180_000 });
    await api.dispose();
    ids = Object.fromEntries((await journalSql((sql) => sql<{ id: number; overall: string }[]>`SELECT id, overall FROM tasting_notes WHERE overall LIKE 'Overall %'`)).map((row) => [Number(row.overall.slice(8)), row.id]));
    pickBottle = (await journalSql((sql) => sql<{ id: number }[]>`SELECT id FROM bottles WHERE is_single_barrel`))[0]!.id;
    standardBottle = (await journalSql((sql) => sql<{ id: number }[]>`SELECT b.id FROM bottles b JOIN expressions e ON e.id = b.expression_id WHERE e.name = 'Review Focus 1' AND NOT b.is_single_barrel`))[0]!.id;
    page = await (await browser.newContext({ baseURL })).newPage();
    await signIn(page);
  });

  test.afterAll(async () => { await page.context().close(); });

  const panel = () => page.getByRole("region", { name: /Tonight.s pour|Editing / });
  const pane = () => page.getByTestId("pane");
  const heading = () => panel().getByRole("heading", { level: 2 });
  const note = (name: string) => panel().getByRole("textbox", { name });
  const editButton = () => pane().getByRole("button", { name: "Edit tasting" });
  const save = () => panel().getByRole("button", { name: /Save changes|Saving|Save pour/ });
  const status = () => panel().getByRole("status").filter({ hasText: /\S/ });
  const prompt = () => panel().getByRole("alertdialog");
  const tasting = (id: number) => journalSql((sql) => sql<Tasting[]>`SELECT id, bottle_id, source, tasted_at, overall, nose, tasted_on::text FROM tasting_notes WHERE id = ${id}`.then((rows) => rows[0]));
  const count = () => journalSql((sql) => sql<{ n: number }[]>`SELECT count(*)::int AS n FROM tasting_notes`.then((rows) => rows[0]!.n));

  async function open(id: number, query = "") {
    await page.goto(`/journal?sel=${id}${query}`);
    await expect(pane().getByTestId("pane-selected")).toBeVisible();
  }
  async function edit(id: number) {
    await open(id);
    await editButton().click();
    await expect(heading()).toHaveText(/^Editing /);
  }
  /** A draft in Tonight's pour: Review Focus 2 (one bottle, chosen for you) with a nose. */
  async function draft(text = "Draft nose") {
    await panel().getByRole("combobox", { name: "Search labels" }).fill("review");
    await panel().getByRole("option", { name: /Review Focus 2/ }).click();
    await panel().getByRole("button", { name: "+ Nose" }).click();
    await note("Nose").fill(text);
  }

  test("Edit tasting scrolls to the panel and loads the tasting, with Delete, Cancel and Save changes at the right of the heading", async () => {
    const row = (await tasting(ids[0]!))!;
    await open(ids[0]!);
    await pane().scrollIntoViewIfNeeded();
    await editButton().click();

    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");
    await expect(panel()).toBeInViewport();
    await expect(panel().getByTestId("bottle-chip")).toBeFocused();
    const day = new Date(`${row.tasted_on}T12:00:00`);
    await expect(panel().getByTestId("edit-date")).toHaveText(`${day.toLocaleString("en-US", { month: "short" })} ${day.getDate()}`);

    // The three buttons sit together at the right of the heading, in this order, Delete outlined in red and Save changes the primary.
    // Measured in one go (the panel is still scrolling into view): the heading, then Delete tasting, Cancel and Save changes.
    const [title, del, cancel, saveBox] = await panel().evaluate((section) => {
      const rect = (node: Element | null | undefined) => { const r = node!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      const button = (name: string) => [...section.querySelectorAll("button")].find((node) => node.textContent?.trim() === name);
      return [rect(section.querySelector("h2")), rect(button("Delete tasting")), rect(button("Cancel")), rect(button("Save changes"))];
    });
    expect(del!.x).toBeGreaterThan(title!.x + title!.width);
    expect(cancel!.x).toBeGreaterThan(del!.x + del!.width - 1);
    expect(saveBox!.x).toBeGreaterThan(cancel!.x + cancel!.width - 1);
    for (const other of [del!, cancel!, saveBox!]) expect(Math.abs(other.y + other.height / 2 - (title!.y + title!.height / 2))).toBeLessThan(title!.height / 2);
    expect(saveBox!.x + saveBox!.width).toBeGreaterThan((await panel().boundingBox())!.x + (await panel().boundingBox())!.width - 60);
    await expect(save()).toHaveText("Save changes");
    await expect(save()).toBeEnabled();
    await expect(panel().getByRole("button", { name: "Delete tasting" })).toHaveCSS("border-top-color", /^(?!rgb\(0, 0, 0\))/);

    // The label chip is locked: no search, no change-label button, and not a button at all.
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toHaveCount(0);
    await expect(panel().getByRole("button", { name: /Change label/ })).toHaveCount(0);
    await expect(panel().getByTestId("label-chip")).toContainText("Review Focus 1");
    await panel().getByTestId("label-chip").click();
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toHaveCount(0);
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");

    // The bottle, the dial and the tape stay; notes and flavors are loaded.
    await expect(panel().getByTestId("bottle-chip")).toContainText("Standard");
    await expect(panel().getByRole("slider", { name: /Fill level/ })).toBeVisible();
    await expect(panel().getByTestId("opened-tape")).toBeVisible();
    await expect(note("Nose")).toHaveValue("Nose 0");
    await expect(note("Overall")).toHaveValue("Overall 0");
    await expect(panel().getByRole("button", { name: /Remove caramel/i })).toBeVisible();
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toHaveCount(0);
  });

  test("Save changes updates the row in place, writes the note, and resets to Tonight's pour with the tasting still selected", async () => {
    const before = await count();
    await edit(ids[0]!);
    await note("Overall").fill("Edited overall");
    await note("Nose").fill("Edited nose");
    await save().click();

    await expect(status()).toContainText("Saved");
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toBeVisible();
    await expect(pane().getByTestId("pane-selected")).toContainText("Edited overall");
    await expect(pane().getByTestId("pane-selected")).toContainText("Edited nose");
    await expect(page).toHaveURL(new RegExp(`sel=${ids[0]}\\b`));
    const first = page.getByTestId("tasting-row").first();
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(first).toContainText("Review Focus 1");
    expect(await count()).toBe(before);
    expect(await tasting(ids[0]!)).toMatchObject({ overall: "Edited overall", nose: "Edited nose", bottle_id: standardBottle, source: "owned" });
  });

  test("changing the bottle in the menu moves the tasting to that bottle; Elsewhere makes it a bar pour with a place", async () => {
    await edit(ids[6]!);
    await expect(panel().getByTestId("bottle-chip")).toContainText("Standard");
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Binny's pick/ }).click();
    await expect(panel().getByTestId("bottle-chip")).toContainText("Binny's pick");
    await save().click();
    await expect(status()).toContainText("Saved");
    expect(await tasting(ids[6]!)).toMatchObject({ bottle_id: pickBottle, source: "owned" });
    await expect(pane().getByTestId("pane-variant")).toHaveText("Binny's pick · Barrel 12");

    await edit(ids[6]!);
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Elsewhere/ }).click();
    await expect(panel().getByTestId("source-chip")).toContainText("Bar");
    await panel().getByRole("textbox", { name: "Where was it" }).fill("Dave's place");
    await save().click();
    await expect(status()).toContainText("Saved");
    expect(await tasting(ids[6]!)).toMatchObject({ bottle_id: null, source: "bar", tasted_at: "Dave's place" });
    await expect(pane().getByTestId("pane-provenance")).toContainText("Bar · Dave's place");

    // A pour that had no bottle (the seed stored it as owned) loads as a Bar pour, and its bottle can be chosen.
    await edit(ids[3]!);
    await expect(panel().getByTestId("bottle-chip")).toContainText("Elsewhere");
    await expect(panel().getByTestId("source-chip")).toContainText("Bar");
    await panel().getByTestId("bottle-chip").click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Standard/ }).click();
    await save().click();
    await expect(status()).toContainText("Saved");
    expect(await tasting(ids[3]!)).toMatchObject({ bottle_id: standardBottle, source: "owned" });
  });

  test("Cancel resets without saving", async () => {
    const before = (await tasting(ids[12]!))!;
    await edit(ids[12]!);
    await note("Overall").fill("Should not be saved");
    await panel().getByRole("button", { name: "Cancel" }).click();
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toBeVisible();
    await expect(save()).toBeDisabled();
    await expect(pane().getByTestId("pane-selected")).not.toContainText("Should not be saved");
    expect(await tasting(ids[12]!)).toEqual(before);
  });

  test("Delete tasting asks first: Keep it (or Escape) leaves everything, Delete removes the tasting and resets", async () => {
    const before = await count();
    await edit(ids[12]!);
    await panel().getByRole("button", { name: "Delete tasting" }).click();
    await expect(prompt()).toContainText("Delete this tasting? This can't be undone.");
    await expect(prompt().getByRole("button", { name: "Keep it" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(prompt()).toHaveCount(0);
    await expect(heading()).toHaveText(/^Editing /);

    await panel().getByRole("button", { name: "Delete tasting" }).click();
    await prompt().getByRole("button", { name: "Keep it" }).click();
    await expect(prompt()).toHaveCount(0);
    await expect(heading()).toHaveText(/^Editing /);
    expect(await count()).toBe(before);
    expect(await tasting(ids[12]!)).toBeTruthy();

    await panel().getByRole("button", { name: "Delete tasting" }).click();
    await prompt().getByRole("button", { name: "Delete", exact: true }).click();
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(page.getByText(`${before - 1} tastings`)).toBeVisible();
    expect(await count()).toBe(before - 1);
    expect(await tasting(ids[12]!)).toBeUndefined();
    // The deleted tasting was the selected one, so the first row is shown.
    await expect(page.getByTestId("tasting-row").first()).toHaveAttribute("aria-current", "true");
    await expect(pane().getByTestId("pane-selected")).toBeVisible();
  });

  test("deleting the only row of the last page lands on the new last page, not an empty history", async () => {
    // The rum label has 11 pours: at 10 a page, page 2 holds exactly one.
    const category = (await journalSql((sql) => sql<{ name: string }[]>`SELECT c.name FROM expressions e JOIN categories c ON c.id = e.category_id WHERE e.name = 'Review Island'`))[0]!.name;
    const query = `size=10&category=${encodeURIComponent(category)}`;
    await page.goto(`/journal?${query}&page=2`);
    await expect(page.getByTestId("tasting-row")).toHaveCount(1);
    await expect(page.getByText("11 tastings")).toBeVisible();
    await editButton().click();
    await expect(heading()).toHaveText("Editing Island Glass Review Island");
    await panel().getByRole("button", { name: "Delete tasting" }).click();
    await prompt().getByRole("button", { name: "Delete", exact: true }).click();

    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(page.getByText("10 tastings", { exact: true })).toBeVisible();
    await expect(page.getByTestId("history-empty")).toHaveCount(0);
    await expect(page.getByTestId("tasting-row")).toHaveCount(10);
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();
    await expect(pane().getByTestId("pane-selected")).toBeVisible();
    await expect(page.getByTestId("tasting-row").first()).toHaveAttribute("aria-current", "true");
  });

  test("a draft in Tonight's pour is not overwritten by Edit tasting: Keep my draft drops the edit, Discard it and edit starts it", async () => {
    await open(ids[15]!);
    await draft();
    await editButton().click();
    await expect(prompt()).toContainText("Tonight's pour has an unsaved draft.");
    await expect(prompt().getByRole("button", { name: "Keep my draft" })).toBeFocused();
    await prompt().getByRole("button", { name: "Keep my draft" }).click();
    await expect(prompt()).toHaveCount(0);
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(note("Nose")).toHaveValue("Draft nose");

    // Escape means Keep my draft too.
    await editButton().click();
    await expect(prompt()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(prompt()).toHaveCount(0);
    await expect(note("Nose")).toHaveValue("Draft nose");

    await editButton().click();
    await prompt().getByRole("button", { name: "Discard it and edit" }).click();
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");
    await expect(note("Nose")).toHaveValue("Nose 15");
    await expect(prompt()).toHaveCount(0);
    await panel().getByRole("button", { name: "Cancel" }).click();
  });

  test("Pour another asks the same way: Keep my draft keeps it, Discard it and pour another loads the pour", async () => {
    await open(ids[15]!);
    await draft();
    await pane().getByRole("button", { name: "Pour another" }).click();
    await expect(prompt()).toContainText("Tonight's pour has an unsaved draft.");
    await prompt().getByRole("button", { name: "Keep my draft" }).click();
    await expect(note("Nose")).toHaveValue("Draft nose");
    await expect(panel().getByRole("button", { name: /Review Focus 2/ })).toBeVisible();

    await pane().getByRole("button", { name: "Pour another" }).click();
    await prompt().getByRole("button", { name: "Discard it and pour another" }).click();
    await expect(panel().getByRole("button", { name: /Review Focus 1/ })).toBeVisible();
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(panel().getByRole("textbox", { name: "Nose" })).toHaveCount(0);
    await expect(prompt()).toHaveCount(0);
  });

  test("an edit in progress is the draft: unchanged it just switches, changed it asks to keep editing", async () => {
    await edit(ids[15]!);
    // Unchanged: another tasting takes over at once.
    await page.getByTestId("tasting-row").filter({ hasText: "Review Focus 1" }).nth(1).click();
    await editButton().click();
    await expect(prompt()).toHaveCount(0);
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");

    await note("Overall").fill("Half edited");
    await page.getByTestId("tasting-row").filter({ hasText: "Review Focus 1" }).nth(2).click();
    await editButton().click();
    await expect(prompt()).toContainText("You have unsaved changes to the tasting you are editing.");
    await prompt().getByRole("button", { name: "Keep editing" }).click();
    await expect(note("Overall")).toHaveValue("Half edited");
    await editButton().click();
    await prompt().getByRole("button", { name: "Discard and edit this one" }).click();
    await expect(prompt()).toHaveCount(0);
    await expect(note("Overall")).not.toHaveValue("Half edited");
    await panel().getByRole("button", { name: "Cancel" }).click();
  });

  test("Escape in the flavor find chip or the flavor wheel does not cancel the edit", async () => {
    await edit(ids[9]!);
    await panel().getByRole("button", { name: "+ Flavors" }).click();
    const find = panel().getByRole("combobox", { name: "Find a flavor" });
    await expect(find).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(find).toHaveCount(0);
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");

    await panel().getByRole("button", { name: "Open the flavor wheel" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");
    await expect(panel().getByRole("button", { name: "Save changes" })).toBeVisible();
    await panel().getByRole("button", { name: "Cancel" }).click();
  });

  test("a half-saved composer counts as a draft", async () => {
    await page.goto("/journal");
    await panel().getByRole("combobox", { name: "Search labels" }).fill("review");
    await panel().getByRole("option", { name: /Review Focus 1/ }).click();
    await page.getByRole("listbox", { name: "Which bottle" }).getByRole("option", { name: /Standard/ }).click();
    await panel().getByRole("button", { name: "+ Overall" }).click();
    await note("Overall").fill("Half saved");
    await panel().getByTestId("opened-tape").click();
    await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Mark sealed" }).click();
    await journalSql((sql) => sql`UPDATE bottles SET status = 'sold' WHERE id = ${standardBottle}`);
    await save().click();
    await expect(panel().getByRole("alert")).toContainText("Your pour was saved, but the bottle could not be updated");

    await editButton().click();
    await expect(prompt()).toContainText("Tonight's pour has an unsaved draft.");
    await prompt().getByRole("button", { name: "Keep my draft" }).click();
    await expect(note("Overall")).toHaveValue("Half saved");
  });

  test("a tasting of a bottle that is no longer owned still loads, keeps its bottle and has no dial", async () => {
    await open(ids[18]!);
    await expect(pane().getByTestId("pane-variant")).toHaveText("Standard");
    await editButton().click();
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");
    await expect(panel().getByTestId("bottle-chip")).toContainText("Standard");
    await expect(panel().getByRole("slider", { name: /Fill level/ })).toHaveCount(0);
    await note("Overall").fill("Edited after the bottle left");
    await save().click();
    await expect(status()).toContainText("Saved");
    expect(await tasting(ids[18]!)).toMatchObject({ bottle_id: standardBottle, source: "owned", overall: "Edited after the bottle left" });
  });

  test("flavors that are not on the label's wheel are left out on load, said so, and Save changes then succeeds", async () => {
    const id = (await journalSql((sql) => sql<{ id: number }[]>`
      INSERT INTO tasting_notes (owner_id, expression_id, tasted_on, source, tags, overall)
      SELECT e.owner_id, e.id, CURRENT_DATE - 3, 'bar', ARRAY['bourbon/sweet/confectionary/caramel'], 'Stray tag'
      FROM expressions e WHERE e.name = 'Wheel Vodka' RETURNING id`))[0]!.id;
    await edit(id);
    await expect(status()).toContainText("Some flavors from this tasting are not on this label's flavor list and were left out.");
    await expect(panel().getByRole("button", { name: /Remove/ })).toHaveCount(0);
    await save().click();
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(page.getByTestId("pane-selected")).toBeVisible();
    expect((await journalSql((sql) => sql<{ tags: string[] }[]>`SELECT tags FROM tasting_notes WHERE id = ${id}`))[0]!.tags).toEqual([]);
  });

  test("while a save is in flight the draft prompt is disabled and Edit says so; the finished save does not wipe anything", async () => {
    await open(ids[21]!);
    await draft("Saved while asking");
    await editButton().click();
    await expect(prompt()).toBeVisible();
    let held = false;
    await page.route("**/journal**", async (route) => {
      if (!held && route.request().method() === "POST" && route.request().headers()["next-action"]) { held = true; await new Promise((done) => setTimeout(done, 2500)); }
      await route.continue();
    });
    await save().click();
    await expect(save()).toHaveText("Saving…");
    await expect(prompt().getByRole("button", { name: "Keep my draft" })).toBeDisabled();
    await expect(prompt().getByRole("button", { name: "Discard it and edit" })).toBeDisabled();
    await editButton().click();
    await expect(status()).toContainText("Finishing the save…");
    await expect(status()).toContainText("Saved");
    await page.unroute("**/journal**");
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(prompt()).toHaveCount(0);
    await expect(panel().getByRole("combobox", { name: "Search labels" })).toBeVisible();
  });

  test("two quick Edit clicks: only the last requested load applies", async () => {
    await open(ids[21]!);
    let held = false;
    await page.route("**/journal**", async (route) => {
      if (!held && route.request().method() === "POST" && route.request().headers()["next-action"]) { held = true; await new Promise((done) => setTimeout(done, 3000)); }
      await route.continue();
    });
    await editButton().click(); // tasting A: its response is held
    await page.locator(`[data-testid="tasting-row"][href*="sel=${ids[27]}"]`).click();
    await expect(pane().getByTestId("pane-selected")).toContainText("Overall 27");
    await editButton().click(); // tasting B answers first
    await expect(note("Overall")).toHaveValue("Overall 27");
    await page.waitForTimeout(3600); // A's answer lands late and must be ignored
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");
    await expect(note("Overall")).toHaveValue("Overall 27");
    await page.unroute("**/journal**");
  });

  test("the writing area is frozen while Edit tasting or Pour another loads, so nothing typed can be replaced", async () => {
    await edit(ids[21]!);
    await page.locator(`[data-testid="tasting-row"][href*="sel=${ids[27]}"]`).click();
    await expect(pane().getByTestId("pane-selected")).toContainText("Overall 27");
    let held = 0;
    await page.route("**/journal**", async (route) => {
      if (held < 2 && route.request().method() === "POST" && route.request().headers()["next-action"]) { held += 1; await new Promise((done) => setTimeout(done, 2500)); }
      await route.continue();
    });
    await editButton().click();
    await expect(note("Overall")).toBeDisabled();
    await expect(save()).toBeDisabled();
    await expect(note("Overall")).toHaveValue("Overall 21");
    await expect(note("Overall")).toHaveValue("Overall 27");
    await expect(note("Overall")).toBeEnabled();

    await pane().getByRole("button", { name: "Pour another" }).click();
    await expect(note("Overall")).toBeDisabled();
    await expect(heading()).toHaveText("Editing Copper Lantern Review Focus 1");
    await expect(heading()).toHaveText("Tonight’s pour");
    await expect(panel().getByRole("button", { name: /Review Focus 1/ })).toBeVisible();
    await page.unroute("**/journal**");
  });
});
