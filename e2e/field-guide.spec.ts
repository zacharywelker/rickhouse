import { test, expect } from "@playwright/test";
import postgres from "postgres";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase } from "./support/tournament-field";

let bottleId: number, labelId: number, blendId: number, finishedId: number;
test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  const sql = postgres(process.env.DATABASE_URL!, {
    max: 1,
    onnotice: () => {},
  });
  try {
    const [owner] = await sql`select id from users where username = 'admin'`;
    const [other] = await sql`select id from users where username = 'member'`;
    const [category] =
      await sql`select id from categories where name = 'Bourbon' limit 1`;
    const [brand] =
      await sql`insert into brands (owner_id,name,slug) values (${owner!.id},'Guide Test','guide-test') returning id`;
    const [distillery] =
      await sql`insert into distilleries (owner_id,name,slug,city,state,country) values (${owner!.id},'Guide Kentucky','guide-kentucky','Frankfort','Kentucky','US') returning id`;
    const [mashbill] =
      await sql`insert into mashbills (owner_id) values (${owner!.id}) returning id`;
    await sql`insert into mashbill_grains (mashbill_id,grain,percent,position) values (${mashbill!.id},'Corn',75,0),(${mashbill!.id},'Rye',21,1),(${mashbill!.id},'Malted Barley',4,2)`;
    const makeLabel = async (name: string) => {
      const [label] =
        await sql`insert into expressions (owner_id,brand_id,category_id,name,slug,proof,age_years,size_ml) values (${owner!.id},${brand!.id},${category!.id},${name},${"guide-" + name.toLowerCase().replaceAll(" ", "-")},100,6,750) returning id`;
      await sql`insert into expression_distilleries (expression_id,distillery_id,position) values (${label!.id},${distillery!.id},0)`;
      await sql`insert into expression_mashbills (expression_id,mashbill_id,position) values (${label!.id},${mashbill!.id},0)`;
      return Number(label!.id);
    };
    labelId = await makeLabel("Bourbon");
    const [bottle] =
      await sql`insert into bottles (owner_id,expression_id,status,is_open,fill_pct,is_single_barrel_pick,picked_by,barrel_number,date_opened,price_paid) values (${owner!.id},${labelId},'open',true,75,true,'Guide Club','113','2026-12-01',80) returning id`;
    bottleId = Number(bottle!.id);
    for (const rating of [7, 8])
      await sql`insert into tasting_notes (owner_id,expression_id,bottle_id,tasted_on,rating,tags) values (${owner!.id},${labelId},${bottleId},'2026-12-02',${rating},array['oak'])`;
    for (let n = 0; n < 3; n++) {
      const [b] =
        await sql`insert into bottles (owner_id,expression_id,barrel_number) values (${owner!.id},${labelId},${n === 0 ? "097" : String(n)}) returning id`;
      await sql`insert into tasting_notes (owner_id,expression_id,bottle_id,tasted_on,rating,tags) values (${owner!.id},${labelId},${b!.id},'2026-12-03',2,array['cherry'])`;
    }
    const [foreignBrand] =
      await sql`insert into brands (owner_id,name,slug) values (${other!.id},'Other account private label','other-guide') returning id`;
    const [foreignLabel] =
      await sql`insert into expressions (owner_id,brand_id,category_id,name,slug) values (${other!.id},${foreignBrand!.id},${category!.id},'Hidden comparison','hidden-guide') returning id`;
    await sql`insert into bottles (owner_id,expression_id) values (${other!.id},${foreignLabel!.id})`;
    await sql`insert into tasting_notes (owner_id,expression_id,tasted_on,rating) values (${other!.id},${foreignLabel!.id},'2026-12-03',10)`;
    blendId = await makeLabel("Large blend");
    for (let n = 1; n < 50; n++) {
      const [d] =
        await sql`insert into distilleries (owner_id,name,slug,state,country) values (${owner!.id},${"Guide source " + n},${"guide-source-" + n},${"State " + n},'US') returning id`;
      await sql`insert into expression_distilleries (expression_id,distillery_id,position) values (${blendId},${d!.id},${n})`;
    }
    await sql`update expression_mashbills set distillery_id=${distillery!.id} where expression_id=${blendId}`;
    finishedId = await makeLabel("Port finished blend");
    const [second] =
      await sql`insert into distilleries (owner_id,name,slug,state,country) values (${owner!.id},'Guide Indiana','guide-indiana','Indiana','US') returning id`;
    await sql`insert into expression_distilleries (expression_id,distillery_id,position) values (${finishedId},${second!.id},1)`;
    await sql`update expression_mashbills set distillery_id=${distillery!.id},share_pct=70 where expression_id=${finishedId}`;
    const [m2] =
      await sql`insert into mashbills (owner_id) values (${owner!.id}) returning id`;
    await sql`insert into mashbill_grains (mashbill_id,grain,percent,position) values (${m2!.id},'Corn',100,0)`;
    await sql`insert into expression_mashbills (expression_id,mashbill_id,distillery_id,share_pct,position) values (${finishedId},${m2!.id},${second!.id},30,1)`;
    const [finish] =
      await sql`insert into finishes (owner_id,name,slug,finish_type) values (${owner!.id},'Port','guide-port','fortified') returning id`;
    await sql`insert into expression_finishes (expression_id,finish_id,months,position) values (${finishedId},${finish!.id},8,0)`;
    await sql`insert into expression_finish_mashbills (expression_id,mashbill_id,finish_id,share_pct,position) values (${finishedId},${mashbill!.id},${finish!.id},70,0),(${finishedId},${m2!.id},null,30,1)`;
    const upload = process.env.UPLOAD_DIR!;
    await mkdir(path.join(upload, "bottles"), { recursive: true });
    for (let i = 1; i <= 2; i++) {
      await copyFile(
        path.join(process.cwd(), "e2e/fixtures/bottle.jpg"),
        path.join(upload, "bottles", `guide-${i}.jpg`),
      );
      await sql`insert into expression_photos (expression_id,file_path,thumb_path,is_cutout,is_hero,sort_order) values (${labelId},${`bottles/guide-${i}.jpg`},${`bottles/guide-${i}.jpg`},false,${i === 1},${i})`;
    }
  } finally {
    await sql.end();
  }
});
test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("bottle identity, direct photo selection, inline comparisons and opinion scope", async ({
  page,
}) => {
  await page.goto(`/bottles/${bottleId}`);
  await expect(
    page.getByRole("heading", { name: "Bourbon", exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.locator(".fg-private")).toContainText("Guide Club");
  // The Journal pane: this bottle's tastings first, with the Label | Private Selection switch.
  const pane = page.getByTestId("journal-pane");
  await expect(pane.getByRole("heading", { name: "Journal" })).toBeVisible();
  await expect(pane.getByRole("button", { name: "Private Selection", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(pane.getByTestId("rating-bar").first()).toContainText("7.5/10");
  await expect(pane.getByTestId("flavor-pill").first()).toHaveCSS("border-radius", /^(\d{3,}|[\d.]+e\+\d+)/);
  await expect(pane.getByTestId("journal-tasting")).toHaveCount(2);
  await expect(pane.getByRole("link", { name: /^See all/ })).toHaveCount(0);
  await pane.getByRole("button", { name: "Label", exact: true }).click();
  await expect(pane.getByTestId("rating-bar").first()).toContainText("4.2/10");
  await expect(pane.getByTestId("journal-tasting")).toHaveCount(3);
  await expect(pane.getByRole("link", { name: "See all 5 tastings in the Journal" })).toBeVisible();
  await expect(pane.getByRole("link", { name: "Log a tasting" })).toHaveAttribute("href", `/journal?pour=${bottleId}`);
  const proofComparison = page.locator(".fg-fact-comparison").first();
  await proofComparison.locator("summary").click();
  await expect(proofComparison).toContainText("Same proof");
  await expect(proofComparison.locator("a")).toHaveCount(3);
  await proofComparison.locator("summary").click();
  const old = (await page.locator(".fg-composition").boundingBox())!.y;
  await page.getByRole("button", { name: "Show photo 2", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Show photo 2", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect((await page.locator(".fg-composition").boundingBox())!.y).toBe(old);
  // The old inline compare boxes, the pinned list and "Similar bottles" are gone; Comparison replaces them.
  await expect(page.locator(".fg-connections, .fg-pinned-connections")).toHaveCount(0);
  await expect(page.getByText("Similar bottles")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Comparison/ })).toBeVisible();
  const chip = page.locator(".fg-component .fg-like");
  const likeCount = Number((await chip.innerText()).match(/\d+/)![0]);
  const rows = page.locator(".fg-cmp-row");
  if (likeCount > 4) await page.getByRole("button", { name: `Show all ${likeCount}` }).click();
  await expect(rows).toHaveCount(likeCount);
  await expect(page.locator(".fg-cmp-row .fg-phrase").first()).toHaveText(
    "Barrel 097",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".field-guide")).not.toContainText(
    "Other account private label",
  );
  await rows.first().locator("a.fg-cmp-name").click();
  await expect(page).not.toHaveURL(`/bottles/${bottleId}`);
  await page.goBack();
  await page.screenshot({
    path: "test-results/field-guide-bottle.png",
    fullPage: true,
  });
  await page.goto(`/expressions/${labelId}`);
  await expect(page.locator(".fg-opinion .fg-score")).toHaveText("4.2 / 10");
  await expect(page.locator(".fg-scope")).toHaveText(
    "All tastings of this label",
  );
});

test("large blends show all sources and finished components retain their own finish", async ({
  page,
}) => {
  await page.goto(`/expressions/${blendId}`);
  await expect(page.locator(".fg-component")).toHaveCount(50);
  await expect(page.locator(".fg-component").last()).toContainText("Guide source 49");
  // A label has no bottle of its own to compare, so it offers no comparison chips and no pinned list.
  await expect(page.locator(".fg-like, .fg-pinned-connections, .fg-connections")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/expressions/${finishedId}`);
  const parts = page.locator(".fg-component");
  await expect(parts).toHaveCount(2);
  await expect(parts.nth(0)).toContainText(
    "Port · fortified · 8 months · 70% of blend",
  );
  await expect(parts.nth(1)).toContainText("Unfinished · 30% of blend");
  await expect(parts.nth(1)).not.toContainText("Port");
  await page.screenshot({
    path: "test-results/field-guide-finished.png",
    fullPage: true,
  });
});

test("a blend whose finishes all sit on components still offers the Finish group comparison", async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let focusId: number;
  let ids: number[] = [];
  try {
    const [row] = await sql`select owner_id from bottles where id=${bottleId}`;
    ids = [];
    for (let n = 0; n < 2; n++) {
      const [b] =
        await sql`insert into bottles (owner_id,expression_id) values (${row!.owner_id},${finishedId}) returning id`;
      ids.push(Number(b!.id));
    }
    focusId = ids[0]!;
  } finally {
    await sql.end();
  }
  try {
    await page.goto(`/bottles/${focusId}`);
    const chip = page.getByRole("button", { name: /like this: Finish$/ });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    // The other bottle shares the whole finish set, so it is listed.
    await expect(page.locator(".fg-comparison .fg-cmp-row")).toHaveCount(1);
  } finally {
    // Other tests count the shelf, so leave nothing behind.
    const cleanup = postgres(process.env.DATABASE_URL!, { max: 1 });
    await cleanup`delete from bottles where id = any(${ids})`;
    await cleanup.end();
  }
});

test("opened-date tape edits a real date and the full and empty stops confirm lifecycle changes", async ({
  page,
}) => {
  await page.goto(`/bottles/${bottleId}`);
  const tape = page.getByRole("button", { name: /Change the opened date/ });
  await tape.click();
  await page.getByRole("dialog", { name: /Calendar for Opened/ }).getByRole("button", { name: "Today" }).click();
  await expect(tape).toHaveText(/^Opened [A-Z][a-z]{2} \d{1,2}$/);
  const dial = page.getByRole("slider", { name: "Fill level" });
  await dial.focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("dialog")).toContainText("Mark it sealed?");
  await page.getByRole("button", { name: "Keep it open", exact: true }).click();
  await expect(dial).toHaveAttribute("aria-valuenow", "100");
  await dial.focus();
  await page.keyboard.press("Home");
  await expect(page.getByRole("dialog")).toContainText("Mark it killed?");
  await page.getByRole("button", { name: "Mark killed", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    const [row] = await sql`select status from bottles where id=${bottleId}`;
    expect(row!.status).toBe("killed");
  } finally {
    await sql.end();
  }
});

test("Keep it open persists when a sealed bottle returns to full within one debounce", async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let sealedId: number;
  try {
    const [current] =
      await sql`select owner_id from bottles where id=${bottleId}`;
    const [row] =
      await sql`insert into bottles (owner_id,expression_id) values (${current!.owner_id},${labelId}) returning id`;
    sealedId = Number(row!.id);
  } finally {
    await sql.end();
  }
  await page.goto(`/bottles/${sealedId}`);
  const dial = page.getByRole("slider", { name: "Fill level" });
  await dial.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("End");
  await expect(page.getByRole("dialog")).toContainText("Mark it sealed?");
  await page.route(`**/bottles/${sealedId}`, (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page.getByRole("button", { name: "Keep it open", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Couldn't mark it opened",
  );
  await page.unroute(`**/bottles/${sealedId}`);
  await page.getByRole("button", { name: "Keep it open", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const check = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await expect
      .poll(async () => {
        const [row] =
          await check`select is_open from bottles where id=${sealedId}`;
        return row!.is_open;
      })
      .toBe(true);
  } finally {
    await check.end();
  }
});

test("vintage opinion includes finished bottles of that vintage and excludes other vintages", async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let vintageBottle: number;
  try {
    const [current] =
      await sql`select owner_id from bottles where id=${bottleId}`;
    const [release] =
      await sql`insert into expression_releases (expression_id,name,release_year) values (${labelId},'2018 vintage',2018) returning id`;
    const [nextRelease] =
      await sql`insert into expression_releases (expression_id,name,release_year) values (${labelId},'2019 vintage',2019) returning id`;
    const [first] =
      await sql`insert into bottles (owner_id,expression_id,release_id) values (${current!.owner_id},${labelId},${release!.id}) returning id`;
    const [finished] =
      await sql`insert into bottles (owner_id,expression_id,release_id,status,fill_pct,is_open) values (${current!.owner_id},${labelId},${release!.id},'killed',0,true) returning id`;
    const [next] =
      await sql`insert into bottles (owner_id,expression_id,release_id) values (${current!.owner_id},${labelId},${nextRelease!.id}) returning id`;
    vintageBottle = Number(first!.id);
    for (const [id, rating] of [
      [first!.id, 6],
      [finished!.id, 8],
      [next!.id, 1],
    ])
      await sql`insert into tasting_notes (owner_id,expression_id,bottle_id,tasted_on,rating) values (${current!.owner_id},${labelId},${id},'2026-12-03',${rating})`;
  } finally {
    await sql.end();
  }
  await page.goto(`/bottles/${vintageBottle}`);
  await expect(page.getByTestId("journal-pane").getByTestId("rating-bar").first()).toContainText("7/10");
  await expect(page.getByRole("button", { name: "Private Selection", exact: true })).toHaveCount(0);
});

test("the reading layout remains usable in dark mode and narrower windows", async ({
  page,
}) => {
  await page.goto(`/bottles/${bottleId}`);
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-theme", "dark"),
  );
  await page.screenshot({
    path: "test-results/field-guide-dark.png",
    fullPage: true,
  });
  for (const width of [1024, 864, 736, 375]) {
    await page.setViewportSize({ width, height: 950 });
    // Scope this assertion to the redesigned page; the existing app navigation has its own breakpoint behavior.
    expect(
      await page
        .locator(".field-guide")
        .evaluate((el) => el.scrollWidth > el.clientWidth),
    ).toBe(false);
  }
});

test("bonded designations expand recorded matches without a popup", async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await sql`update expressions set is_bottled_in_bond=true where id=${labelId}`;
  } finally {
    await sql.end();
  }
  await page.goto(`/expressions/${labelId}`);
  const fact = page
    .locator(".fg-fact-comparison")
    .filter({ hasText: "Bottled in Bond" })
    .first();
  await fact.locator("summary").click();
  await expect(fact).toContainText("Recorded as Bottled in Bond");
  await expect(fact.locator("a").first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("visible details, photo tools, age comparisons and stationary stamps", async ({
  page,
}) => {
  await page.goto(`/bottles/${bottleId}`);
  await expect(
    page.getByRole("heading", { name: "Details", exact: true }),
  ).toBeVisible();
  // An earlier test killed this bottle, so a tasting cannot be logged from it.
  await expect(
    page.getByRole("link", { name: "Log a tasting", exact: true }),
  ).toHaveCount(0);
  const gallery = page.locator(".fg-gallery");
  await expect(
    gallery.getByRole("button", { name: "Add photo", exact: true }),
  ).toBeVisible();
  await expect(
    gallery.getByRole("button", { name: "Manage photos", exact: true }),
  ).toBeVisible();
  const photo = (await gallery.locator(".fg-photo").boundingBox())!;
  const tools = (await gallery.locator(".fg-gallery-controls").boundingBox())!;
  expect(tools.y).toBeGreaterThan(photo.y + photo.height);
  await expect(gallery.locator(".fg-photo")).toHaveCSS(
    "border-top-width",
    "1px",
  );
  await expect(page.locator(".fg-section-heading").first()).toHaveCSS(
    "border-bottom-width",
    "1px",
  );
  const age = page.locator(".fg-age");
  await expect(age).toContainText("6");
  const stamps = page.locator("[data-stamp-kind]");
  await expect(stamps.first()).toBeAttached();
  const positions = () =>
    stamps.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("style")));
  const initial = await positions();
  const ageChip = age.getByRole("button", { name: /like this/ });
  const ageMatchCount = Number((await ageChip.innerText()).match(/\d+/)![0]);
  await ageChip.click();
  await expect(page.getByRole("heading", { name: /^Comparison/ })).toContainText("matching age");
  if (ageMatchCount > 4) await page.getByRole("button", { name: `Show all ${ageMatchCount}` }).click();
  await expect(page.locator(".fg-cmp-row")).toHaveCount(ageMatchCount);
  await gallery.getByRole("button", { name: "Add photo", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Link to a photo" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.waitForTimeout(150);
  expect(await positions()).toEqual(initial);
  await gallery
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Manage photos" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Hide for this bottle" })
      .first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect(await positions()).toEqual(initial);
  await page.goto(`/expressions/${labelId}`);
  await expect(
    page.getByRole("heading", { name: "Label details and vintages" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Tasting notes", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".fg-gallery")
      .getByRole("button", { name: "Manage photos", exact: true }),
  ).toBeVisible();
});

test("age comparisons resolve bottle and vintage overrides without matching a range", async ({
  page,
}) => {
  let rangeId = 0;
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    const [source] =
      await sql`select owner_id from bottles where id=${bottleId}`;
    await sql`update bottles set age_years=7 where id=${bottleId}`;
    const candidates =
      await sql`select id from bottles where expression_id=${labelId} and id<>${bottleId} and release_id is null order by id limit 3`;
    await sql`update bottles set age_years=7 where id=${candidates[0]!.id}`;
    const [release] =
      await sql`insert into expression_releases (expression_id,name,age_years) values (${labelId},'Seven years',7) returning id`;
    await sql`update bottles set release_id=${release!.id} where id=${candidates[1]!.id}`;
    await sql`update bottles set age_years=7,age_statement='7–10 years' where id=${candidates[2]!.id}`;
    rangeId = Number(candidates[2]!.id);
    // These statements must not accidentally acquire the label's six-year age.
    await sql`insert into bottles (owner_id,expression_id,age_statement) values (${source!.owner_id},${labelId},'Unknown older stock')`;
    // Twenty years is far from seven, so it is never listed beside it.
    await sql`insert into bottles (owner_id,expression_id,age_years,barrel_number) values (${source!.owner_id},${labelId},20,'FAR20')`;
  } finally {
    await sql.end();
  }
  await page.goto(`/bottles/${bottleId}`);
  const age = page.locator(".fg-age");
  await expect(age).toContainText("7");
  const ageChip = age.getByRole("button", { name: /like this/ });
  const n = Number((await ageChip.innerText()).match(/\d+/)![0]);
  expect(n).toBeGreaterThanOrEqual(2);
  await ageChip.click();
  if (n > 4) await page.getByRole("button", { name: `Show all ${n}` }).click();
  await expect(page.locator(".fg-cmp-row")).toHaveCount(n);
  await expect(page.locator(".fg-comparison")).not.toContainText("FAR20");
  // A "7–10 years" statement is a range, not an exact seven: close, so Exact only drops it.
  const rangeRow = page.locator(`.fg-cmp-row a[href="/bottles/${rangeId}"]`);
  await expect(rangeRow).toHaveCount(1);
  await page.getByLabel("Exact only").check();
  await expect(rangeRow).toHaveCount(0);
});

test("label photo editor keeps the remaining photo manageable", async ({
  page,
}) => {
  await page.goto(`/expressions/${labelId}`);
  await page
    .locator(".fg-gallery")
    .getByRole("button", { name: "Manage photos", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "Manage photos" });
  await editor
    .getByRole("button", { name: "Remove photo 2", exact: true })
    .click();
  await expect(
    editor.getByRole("button", { name: "Remove photo 2", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Remove photo 1", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".fg-gallery .fg-photo")).toBeVisible();
});

test("difference asterisk opens on click, closes on Escape, and the selection line names one type", async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let differentId: number, sameId: number, bothId: number;
  try {
    const [current] =
      await sql`select owner_id from bottles where id=${bottleId}`;
    const make = async (proof: string | null, single: boolean, pick: boolean) => {
      const [row] =
        await sql`insert into bottles (owner_id,expression_id,proof,is_single_barrel,is_single_barrel_pick) values (${current!.owner_id},${labelId},${proof},${single},${pick}) returning id`;
      return Number(row!.id);
    };
    differentId = await make("112", false, false);
    sameId = await make("100", false, false);
    bothId = await make(null, true, true);
  } finally {
    await sql.end();
  }
  const note = "Only this bottle. Other bottles of this label can differ.";
  await page.goto(`/bottles/${differentId}`);
  const proof = page.locator(".fg-specs .fg-note").first();
  await expect(proof.locator(".fg-asterisk")).toBeVisible();
  await proof.click();
  await expect(proof.getByText(note)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(proof.getByText(note)).toBeHidden();
  await page.goto(`/bottles/${sameId}`);
  await expect(page.locator(".fg-specs .fg-asterisk")).toHaveCount(0);
  await page.goto(`/bottles/${bottleId}`);
  await expect(page.locator(".fg-category")).toHaveText("Bourbon · Private Selection");
  await page.goto(`/bottles/${bothId}`);
  await expect(page.locator(".fg-category")).toHaveText("Bourbon · Private Selection");
  await expect(page.locator(".fg-category")).not.toContainText("Single Barrel");
});

test("bottle switcher shows three bottles and +N, keeps the current one, and hides for a lone bottle", async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  const ids: number[] = [];
  let loneId: number;
  try {
    const [current] = await sql`select owner_id, expression_id from bottles where id=${bottleId}`;
    const [source] = await sql`select brand_id, category_id from expressions where id=${current!.expression_id}`;
    const makeLabel = async (name: string) =>
      Number((await sql`insert into expressions (owner_id,brand_id,category_id,name,slug) values (${current!.owner_id},${source!.brand_id},${source!.category_id},${name},${"switch-" + name.toLowerCase().replaceAll(" ", "-")}) returning id`)[0]!.id);
    const many = await makeLabel("Switch five");
    for (let n = 1; n <= 5; n++)
      ids.push(Number((await sql`insert into bottles (owner_id,expression_id,barrel_number) values (${current!.owner_id},${many},${String(n)}) returning id`)[0]!.id));
    const lone = await makeLabel("Switch one");
    loneId = Number((await sql`insert into bottles (owner_id,expression_id) values (${current!.owner_id},${lone}) returning id`)[0]!.id);
  } finally {
    await sql.end();
  }
  await page.setViewportSize({ width: 1100, height: 800 });
  const last = ids[4]!;
  await page.goto(`/bottles/${last}`);
  const switcher = page.getByRole("navigation", { name: "Bottles of this label" });
  await expect(switcher.locator("a")).toHaveCount(3);
  await expect(switcher.getByRole("button", { name: "+2" })).toBeVisible();
  await expect(switcher.locator('a[aria-current="page"]')).toHaveCount(1);
  expect((await page.locator(".fg-topbar").boundingBox())!.height).toBeLessThanOrEqual(36);
  await switcher.getByRole("button", { name: "+2" }).click();
  await page.keyboard.press("Escape");
  await expect(switcher.getByRole("menu")).toHaveCount(0);
  await switcher.getByRole("button", { name: "+2" }).click();
  await switcher.getByRole("menu").locator("a").first().click();
  // The selected bottle swaps into the last visible slot, so the menu holds ids[2] and ids[3].
  await expect(page).toHaveURL(new RegExp(`/bottles/${ids[2]}$`));
  await expect(switcher.locator('a[aria-current="page"]')).toHaveCount(1);
  await page.goto(`/bottles/${loneId!}`);
  await expect(page.getByRole("navigation", { name: "Bottles of this label" })).toHaveCount(0);
});

test("comparison: counts match rows, Exact only drops close, Details has mashbill bars, a finish selects itself", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    const [owner] = await sql`select id from users where username = 'admin'`;
    const [other] = await sql`select id from users where username = 'member'`;
    const [category] = await sql`select id from categories where name = 'Bourbon' limit 1`;
    const [brand] = await sql`insert into brands (owner_id,name,slug) values (${owner!.id},'Compare Brand','compare-brand') returning id`;
    const [d] = await sql`insert into distilleries (owner_id,name,slug,state,country) values (${owner!.id},'Compare Distillery','compare-distillery','Kentucky','US') returning id`;
    const grains = async (ownerId: number, rows: [string, number][]) => {
      const [m] = await sql`insert into mashbills (owner_id) values (${ownerId}) returning id`;
      // One statement: a trigger checks the running total on every insert.
      await sql`insert into mashbill_grains ${sql(rows.map(([grain, percent], position) => ({ mashbill_id: m!.id, grain, percent, position })))}`;
      return Number(m!.id);
    };
    const exact = await grains(owner!.id, [["Corn", 60], ["Rye", 30], ["Malted Barley", 10]]);
    const near = await grains(owner!.id, [["Corn", 59], ["Rye", 31], ["Malted Barley", 10]]);
    const far = await grains(owner!.id, [["Corn", 100]]);
    const [port] = await sql`insert into finishes (owner_id,name,slug,finish_type) values (${owner!.id},'Compare Port','compare-port','fortified') returning id`;
    const make = async (ownerId: number, brandId: number, distilleryId: number, name: string, mashbillId: number | null, age: number | null, finishId: number | null) => {
      const [label] = await sql`insert into expressions (owner_id,brand_id,category_id,name,slug,proof,age_years,size_ml) values (${ownerId},${brandId},${category!.id},${name},${"cmp-" + name.toLowerCase().replaceAll(" ", "-")},100,${age},750) returning id`;
      await sql`insert into expression_distilleries (expression_id,distillery_id,position) values (${label!.id},${distilleryId},0)`;
      if (mashbillId) await sql`insert into expression_mashbills (expression_id,mashbill_id,position) values (${label!.id},${mashbillId},0)`;
      if (finishId) await sql`insert into expression_finishes (expression_id,finish_id,months,position) values (${label!.id},${finishId},6,0)`;
      const [b] = await sql`insert into bottles (owner_id,expression_id) values (${ownerId},${label!.id}) returning id`;
      return Number(b!.id);
    };
    const focusId = await make(owner!.id, brand!.id, d!.id, "Focus Bottle", exact, 6, port!.id);
    await make(owner!.id, brand!.id, d!.id, "Same Bottle", exact, 6, port!.id);
    await make(owner!.id, brand!.id, d!.id, "Close Bottle", near, 7, null);
    await make(owner!.id, brand!.id, d!.id, "Far Bottle", far, 12, null);
    await make(owner!.id, brand!.id, d!.id, "Blank Bottle", null, null, null);
    const [foreign] = await sql`insert into brands (owner_id,name,slug) values (${other!.id},'Foreign Compare','foreign-compare') returning id`;
    const [foreignD] = await sql`insert into distilleries (owner_id,name,slug,state,country) values (${other!.id},'Foreign Distillery','foreign-distillery','Kentucky','US') returning id`;
    await make(other!.id, foreign!.id, foreignD!.id, "Foreign Match", await grains(other!.id, [["Corn", 60], ["Rye", 30], ["Malted Barley", 10]]), 6, null);

    await page.goto(`/bottles/${focusId}`);
    const comparison = page.locator(".fg-comparison");
    const rows = comparison.locator(".fg-cmp-row");
    const chip = page.locator(".fg-component .fg-like");
    // Same and Close are listed, and so is the Blank label: its recipe is unknown but it shares the producer. The other recipe and the other account's bottle are not.
    await expect(rows).toHaveCount(3);
    await expect(chip).toContainText("3 like this");
    await expect(comparison).not.toContainText("Foreign Match");
    await expect(comparison).not.toContainText("Far Bottle");
    await expect(comparison).toContainText("Blank Bottle");
    await expect(page.locator(".fg-connections, .fg-pinned-connections")).toHaveCount(0);

    // Details: a full side-by-side table named by the two bottles, with bars for the mashbill and no verdict on Rating.
    await rows.filter({ hasText: "Same Bottle" }).getByRole("button", { name: /Show details/ }).click();
    const table = comparison.getByRole("table", { name: "Full comparison" });
    await expect(table.getByRole("columnheader", { name: "Compare Brand Focus Bottle" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "Compare Brand Same Bottle" })).toBeVisible();
    await expect(table).not.toContainText("This bottle");
    await expect(table.getByRole("row", { name: /^Mashbill/ }).locator(".fg-grain-bar")).toHaveCount(2);
    await expect(table.getByRole("row", { name: /^Proof \/ ABV/ })).toContainText("100 / 50%");
    await expect(table.getByRole("row", { name: /^Rating/ }).getByRole("cell").last()).toHaveText("");

    // Exact only turns off close, and the chip follows the list.
    await comparison.getByLabel("Exact only").check();
    await expect(rows).toHaveCount(2);
    await expect(chip).toContainText("2 like this");
    await comparison.getByLabel("Exact only").uncheck();
    await expect(rows).toHaveCount(3);

    // A finish selects itself, shows its link strip and replaces the component selection.
    await page.locator(".fg-finish-lines").getByRole("button", { name: "Compare Port" }).click();
    const strip = page.getByRole("group", { name: "Compare Port" });
    await expect(strip.getByRole("link", { name: "Open finish page" })).toBeVisible();
    await expect(comparison.getByRole("heading")).toContainText("matching Compare Port");
    await expect(page.locator(".fg-component.fg-sel")).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Same Bottle");
    await strip.getByRole("button", { name: /Clear|Stop comparing/ }).click();
    await expect(page.locator(".fg-component.fg-sel")).toHaveCount(1);
    await expect(rows).toHaveCount(3);
  } finally {
    await sql.end();
  }
});

test("a blend compares all components by default and one component on request", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let blendBottle: number;
  try {
    const [row] = await sql`select owner_id from bottles where id=${bottleId}`;
    const [source] = await sql`select brand_id, category_id from expressions where id=${finishedId}`;
    const [bottle] = await sql`insert into bottles (owner_id,expression_id) values (${row!.owner_id},${finishedId}) returning id`;
    blendBottle = Number(bottle!.id);
    // A label whose only recipe is plain corn, like the blend's second component.
    const [m] = await sql`insert into mashbills (owner_id) values (${row!.owner_id}) returning id`;
    await sql`insert into mashbill_grains (mashbill_id,grain,percent,position) values (${m!.id},'Corn',100,0)`;
    const [label] = await sql`insert into expressions (owner_id,brand_id,category_id,name,slug,proof,size_ml) values (${row!.owner_id},${source!.brand_id},${source!.category_id},'Corn Only','cmp-corn-only',100,750) returning id`;
    await sql`insert into expression_mashbills (expression_id,mashbill_id,position) values (${label!.id},${m!.id},0)`;
    await sql`insert into bottles (owner_id,expression_id) values (${row!.owner_id},${label!.id})`;
  } finally {
    await sql.end();
  }
  await page.goto(`/bottles/${blendBottle}`);
  const all = page.getByRole("button", { name: /^All components/ });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: /^Comparison/ })).toContainText("matching all components");
  const second = page.locator(".fg-component").nth(1);
  const secondChip = second.locator(".fg-like");
  await expect(secondChip).toBeVisible();
  const n = Number((await secondChip.innerText()).match(/\d+/)![0]);
  await secondChip.click();
  await expect(second).toHaveClass(/fg-sel/);
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("heading", { name: /^Comparison/ })).toContainText("matching component 2");
  if (n > 4) await page.getByRole("button", { name: `Show all ${n}` }).click();
  await expect(page.locator(".fg-cmp-row")).toHaveCount(n);
});

test("bottle switcher collapses identical sealed bottles into one Sealed × n item", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let first: number;
  try {
    const [current] = await sql`select owner_id, expression_id from bottles where id=${bottleId}`;
    const [source] = await sql`select brand_id, category_id from expressions where id=${current!.expression_id}`;
    const label = Number((await sql`insert into expressions (owner_id,brand_id,category_id,name,slug) values (${current!.owner_id},${source!.brand_id},${source!.category_id},${"Switch triple"},${"switch-triple"}) returning id`)[0]!.id);
    const ids: number[] = [];
    for (let n = 0; n < 3; n++)
      ids.push(Number((await sql`insert into bottles (owner_id,expression_id) values (${current!.owner_id},${label}) returning id`)[0]!.id));
    first = ids[0]!;
  } finally {
    await sql.end();
  }
  await page.goto(`/bottles/${first}`);
  const switcher = page.getByRole("navigation", { name: "Bottles of this label" });
  await expect(switcher.locator("a")).toHaveCount(1);
  await expect(switcher.getByText("Sealed × 3")).toBeVisible();
  await expect(switcher.locator('a[aria-current="page"]')).toHaveCount(1);
});

test("marking the seeded blend's 78/10/12 inferred stripes only that bar, on the label and on the bottle page", async ({ page }) => {
  const recipe = "78% Corn · 10% Rye · 12% Malted Barley";
  const bars = (path: string) => page.goto(path).then(() => page.locator(".fg-recipe .fg-grain-bar"));
  for (const path of ["/expressions/1", "/bottles/1"]) {
    const all = await bars(path);
    await expect(all).toHaveCount(3);
    await expect(page.locator(".fg-grain-bar.fg-inferred")).toHaveCount(0);
  }
  await page.goto("/expressions/1/edit?look=new");
  await page.getByRole("radiogroup", { name: `Source of ${recipe}` }).getByRole("radio", { name: "Inferred", exact: true }).click();
  await page.getByRole("button", { name: "Save label", exact: true }).click();
  await expect(page).toHaveURL(/\/expressions\/1$/);
  for (const path of ["/expressions/1", "/bottles/1"]) {
    const all = await bars(path);
    await expect(all).toHaveCount(3);
    const striped = page.locator(".fg-grain-bar.fg-inferred");
    await expect(striped).toHaveCount(1);
    await expect(page.locator(".fg-recipe").filter({ hasText: "78% Corn" }).locator(".fg-grain-bar.fg-inferred")).toHaveCount(1);
    // The stripe is really drawn: a gradient on each segment of that bar, none on the other recipes' bars.
    const image = (bar: ReturnType<typeof page.locator>) => bar.locator("> span").evaluateAll((spans) => spans.map((s) => getComputedStyle(s).backgroundImage));
    const stripedImages = await image(striped);
    expect(stripedImages).toHaveLength(3);
    expect(stripedImages.every((v) => v.includes("gradient"))).toBe(true);
    const plain = page.locator(".fg-grain-bar:not(.fg-inferred)");
    await expect(plain).toHaveCount(2);
    for (const bar of await plain.all()) expect((await image(bar)).every((v) => v === "none")).toBe(true);
    // The note opens from the keyboard and is then visible.
    const note = page.locator('[role="note"]', { hasText: "Mashbill identified from outside the label" });
    await expect(note).toBeHidden();
    await page.keyboard.press("Tab");
    await striped.locator("xpath=ancestor::*[contains(@class,'fg-note')][1]").focus();
    await expect(note).toBeVisible();
  }
});
