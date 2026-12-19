import { test, expect, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { assertThrowawayDatabase } from "./support/tournament-field";

let bottleId: number;
test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    const [owner] = await sql`select id from users where username = 'admin'`;
    const [category] = await sql`select id from categories where name = 'Bourbon' limit 1`;
    const [brand] = await sql`insert into brands (owner_id,name,slug) values (${owner!.id},'Layout Test','layout-test') returning id`;
    const [label] = await sql`insert into expressions (owner_id,brand_id,category_id,name,slug,proof,age_years,size_ml,is_bottled_in_bond,is_straight,is_cask_strength) values (${owner!.id},${brand!.id},${category!.id},'Bonded Bourbon','layout-bonded',100,6,750,true,true,true) returning id`;
    const [bottle] = await sql`insert into bottles (owner_id,expression_id,status,is_single_barrel_pick,picked_by,barrel_number,price_paid) values (${owner!.id},${label!.id},'sealed',true,'Layout Club','42',55) returning id`;
    bottleId = Number(bottle!.id);
  } finally {
    await sql.end();
  }
});
test.beforeEach(async ({ page }) => {
  await signIn(page);
});

type Rect = { x: number; y: number; width: number; height: number };

/** What a person sees of an element: its text and its controls, not the full width of a block that is mostly empty. */
const visibleRects = (page: Page, selector: string): Promise<Rect[]> =>
  page.evaluate((sel) => {
    const out: Rect[] = [];
    const range = document.createRange();
    // Every match: the bottle page renders a second .fg-specs (bond comparison) when the bond stamp is on.
    for (const el of document.querySelectorAll(sel)) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) out.push({ x: r.x, y: r.y, width: r.width, height: r.height });
      }
      for (const c of el.querySelectorAll("button, a, summary, input")) {
        const r = c.getBoundingClientRect();
        out.push({ x: r.x, y: r.y, width: r.width, height: r.height });
      }
    }
    return out.filter((r) => r.width > 0 && r.height > 0);
  }, selector);

/** The stamp as rendered: getBoundingClientRect includes the rotation (up to 18 degrees), so this is the box a corner can poke out of. Reads until two consecutive reads match, so a re-measure cannot move it mid-test. */
async function stampBox(stamp: Locator): Promise<Rect> {
  const read = () => stamp.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  let prev = await read();
  for (let i = 0; i < 20; i++) {
    await stamp.page().waitForTimeout(100);
    const next = await read();
    if (JSON.stringify(next) === JSON.stringify(prev)) return next;
    prev = next;
  }
  throw new Error("stamp position never settled");
}

const touches = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const width of [864, 1001, 1100, 1440, 1728]) {
  test(`stamps overlap neither the stat strip nor the title at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/bottles/${bottleId}`);
    const stamps = page.locator("[data-stamp-kind]");
    await expect(stamps.first()).toBeVisible();
    const count = await stamps.count();
    expect(count).toBeGreaterThanOrEqual(3);
    const targets = [["stat strip", await visibleRects(page, ".fg-specs")], ["title", await visibleRects(page, "h1")]] as const;
    expect(targets[0][1].length).toBeGreaterThan(0);
    expect(targets[1][1].length).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const square = await stampBox(stamps.nth(i));
      for (const [name, rects] of targets) {
        const hit = rects.find((r) => touches(square, r));
        expect(hit, `stamp ${i} (${await stamps.nth(i).getAttribute("data-stamp-kind")}) at ${width}px overlaps the ${name}: stamp ${JSON.stringify(square)} vs ${JSON.stringify(hit)}`).toBeUndefined();
      }
    }
  });
}

// in/on/for/with are lowercased too: the owner's Title Case rule treats them as short words, like a, an, and, of, the, to.
const SMALL = new Set(["a", "an", "and", "of", "the", "to", "in", "on", "for", "with"]);
/** Title Case or ALL CAPS; small words stay lowercase unless first. Digits, symbols and capitalised words pass. */
function isTitleCase(heading: string): boolean {
  const text = heading.replace(/\s+/g, " ").trim();
  if (!/[a-z]/.test(text)) return true; // all caps, digits or symbols
  return text.split(" ").every((word, i) => {
    const w = word.replace(/^[^A-Za-z0-9]+/, "");
    if (!w || !/[A-Za-z]/.test(w[0]!)) return true;
    if (i > 0 && SMALL.has(w.toLowerCase().replace(/[^a-z]/g, ""))) return w === w.toLowerCase();
    return /^[A-Z]/.test(w);
  });
}

async function headings(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("h1, h2, h3, [role=dialog] [data-slot=dialog-title], [role=dialog] [role=heading], [role=alertdialog] [role=heading]")]
      .filter((el) => el.getClientRects().length > 0 && !el.closest(".sr-only"))
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean),
  );
}

test("every heading and dialog title on the bottle page is Title Case or all caps", async ({ page }) => {
  await page.goto(`/bottles/${bottleId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const seen = new Set(await headings(page));
  const gallery = page.locator(".fg-gallery");
  for (const name of ["Add photo", "Manage photos"]) {
    await gallery.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    (await headings(page)).forEach((h) => seen.add(h));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  expect(seen.size).toBeGreaterThan(3);
  const bad = [...seen].filter((h) => !isTitleCase(h));
  expect(bad, `headings not in Title Case: ${JSON.stringify(bad)}`).toEqual([]);
});
