import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/**
 * The bottle page's photos (redesign task 12): the reel under the main photo, the Add photo dialog (its attribution step and its
 * real failures) and the Manage photos badges and drag. The photos are real files under the uploads folder and real rows.
 */

const UPLOADS = process.env.UPLOAD_DIR ?? "/data/uploads";
const stamp = () => Date.now().toString(36);
const ownerKey = (id: number) => createHash("sha256").update(String(id)).digest("hex").slice(0, 24);
let adminId: number;
let brandId: number;
let categoryId: number;

async function query<T extends Record<string, unknown>>(run: (sql: postgres.Sql) => Promise<T[]>): Promise<T[]> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

const png = (shade = 170) => sharp({ create: { width: 90, height: 120, channels: 3, background: { r: shade, g: 90, b: 40 } } }).png().toBuffer();

async function photoFile(tag: string, shade: number): Promise<string> {
  await mkdir(path.join(UPLOADS, "bottles", "thumbs"), { recursive: true });
  const file = `e2e-fgp-${tag}-${stamp()}.jpg`;
  const image = sharp({ create: { width: 700, height: 700, channels: 3, background: { r: shade, g: 90, b: 140 } } }).jpeg();
  await image.clone().toFile(path.join(UPLOADS, "bottles", file));
  await image.clone().resize(200).toFile(path.join(UPLOADS, "bottles", "thumbs", file));
  return file;
}

/** A label with `labelPhotos` gallery photos and one bottle with `ownPhotos` own photos. */
async function seed(name: string, labelPhotos: number, ownPhotos: number) {
  const [label] = await query<{ id: number }>((sql) => sql`
    INSERT INTO expressions (brand_id, category_id, name, slug, owner_id) VALUES (${brandId}, ${categoryId}, ${name}, ${`fgp-${name.replace(/\W+/g, "-").toLowerCase()}-${stamp()}`}, ${adminId}) RETURNING id`);
  const labelFiles: string[] = [];
  for (let i = 0; i < labelPhotos; i++) {
    const file = await photoFile(`l${i}`, 20 + i * 25);
    labelFiles.push(file);
    await query((sql) => sql`
      INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_hero, sort_order)
      VALUES (${label!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}) RETURNING id`);
  }
  const [bottle] = await query<{ id: number }>((sql) => sql`INSERT INTO bottles (expression_id, owner_id) VALUES (${label!.id}, ${adminId}) RETURNING id`);
  const ownFiles: string[] = [];
  for (let i = 0; i < ownPhotos; i++) {
    const file = await photoFile(`o${i}`, 200 - i * 50);
    ownFiles.push(file);
    await query((sql) => sql`
      INSERT INTO bottle_images (bottle_id, file_path, thumb_path, is_primary, sort_order, kind)
      VALUES (${bottle!.id}, ${`bottles/${file}`}, ${`bottles/thumbs/${file}`}, ${i === 0}, ${i}, ${i === 0 ? "catalog" : "life"}) RETURNING id`);
  }
  return { label: label!.id, bottle: bottle!.id, labelFiles, ownFiles };
}

const counts = async (bottle: number, label: number) => ({
  own: (await query<{ n: number }>((sql) => sql`SELECT count(*)::int AS n FROM bottle_images WHERE bottle_id = ${bottle}`))[0]!.n,
  gallery: (await query<{ n: number }>((sql) => sql`SELECT count(*)::int AS n FROM expression_photos WHERE expression_id = ${label}`))[0]!.n,
  labelPhoto: (await query<{ p: string | null }>((sql) => sql`SELECT photo_path AS p FROM expressions WHERE id = ${label}`))[0]!.p,
});

const gallery = (page: Page) => page.locator(".fg-gallery");
const dialog = (page: Page) => page.getByRole("dialog", { name: /Add Photo|Upload Failed/ });
const chooser = (page: Page) => page.getByLabel("Choose photos");

async function openAdd(page: Page, bottle: number) {
  await page.goto(`/bottles/${bottle}`);
  await gallery(page).getByRole("button", { name: "Add photo", exact: true }).click();
  await expect(dialog(page)).toBeVisible();
}

async function openManage(page: Page) {
  await page.getByRole("button", { name: "Manage photos", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Manage photos" })).toBeVisible();
}

/** A paste carrying an image, fired at `selector`, the way a copied picture reaches the page. */
async function pasteImage(page: Page, selector: string) {
  const bytes = [...(await png())];
  await page.evaluate(
    ([target, data]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(data as number[])], "pasted.png", { type: "image/png" }));
      document.querySelector(target as string)!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    },
    [selector, bytes] as const,
  );
}

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
  [{ id: adminId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM users WHERE username = 'admin'`)) as [{ id: number }];
  [{ id: categoryId }] = (await query<{ id: number }>((sql) => sql`SELECT id FROM categories WHERE name = 'Bourbon' LIMIT 1`)) as [{ id: number }];
  [{ id: brandId }] = (await query<{ id: number }>((sql) => sql`INSERT INTO brands (name, slug, owner_id) VALUES ('Reel Brand', 'reel-brand-fgp', ${adminId}) RETURNING id`)) as [{ id: number }];
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test.describe("the reel", () => {
  test("shows arrows only on hover or focus and only in a direction it can scroll, and a thumbnail picks the main photo", async ({ page }) => {
    const { bottle, labelFiles } = await seed("Reel", 10, 0);
    await page.goto(`/bottles/${bottle}`);
    const forward = gallery(page).getByRole("button", { name: "Scroll photos forward" });
    const back = gallery(page).getByRole("button", { name: "Scroll photos back" });
    // At rest: the reel is at its start, so there is no way back, and the way forward is not shown until the pointer or focus is on the reel.
    await expect(forward).toBeHidden();
    await expect(back).toHaveCount(0);
    await gallery(page).locator(".fg-reel").hover();
    await expect(forward).toBeVisible();
    await expect(back).toHaveCount(0);
    await forward.click();
    await expect(back).toBeVisible();
    // Off the reel again, both are hidden.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.mouse.move(0, 0);
    await expect(back).toBeHidden();
    // Keyboard focus on a thumbnail shows them too.
    await gallery(page).getByRole("button", { name: "Show photo 3" }).focus();
    await expect(back).toBeVisible();
    // A thumbnail makes its photo the main one.
    await gallery(page).getByRole("button", { name: "Show photo 3" }).click();
    await expect(gallery(page).getByRole("button", { name: "Show photo 3" })).toHaveAttribute("aria-pressed", "true");
    await expect(gallery(page).locator(".fg-photo img").first()).toHaveAttribute("src", new RegExp(labelFiles[2]!));
  });

  test("a short reel has no arrows even on hover, and the main photo opens full size", async ({ page }) => {
    const { bottle, labelFiles } = await seed("ShortReel", 2, 0);
    await page.goto(`/bottles/${bottle}`);
    await gallery(page).locator(".fg-reel").hover();
    await expect(gallery(page).getByRole("button", { name: /Scroll photos/ })).toHaveCount(0);
    await gallery(page).getByRole("button", { name: /open full size/ }).click();
    const full = page.getByRole("dialog");
    await expect(full).toBeVisible();
    await expect(full.locator("img")).toHaveAttribute("src", new RegExp(`bottles/${labelFiles[0]}`));
  });
});

test.describe("Add photo", () => {
  test("a chosen file shows the success badge on its photo, then Bottle posts it to the bottle only", async ({ page }) => {
    const { bottle, label } = await seed("AddBottle", 0, 0);
    await openAdd(page, bottle);
    const requests: Array<{ url: string }> = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/")) requests.push({ url: request.url() });
    });
    await chooser(page).setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await png() });
    // Nothing is sent until the person says where it belongs.
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Bottle", exact: true })).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Label", exact: true })).toBeVisible();
    expect(requests).toHaveLength(0);
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the bottle.")).toBeVisible();
    expect(requests.filter((r) => r.url.includes(`/api/bottles/${bottle}/images`))).toHaveLength(1);
    // bottleOnly: the label did not take the photo as its own.
    expect(await counts(bottle, label)).toEqual({ own: 1, gallery: 0, labelPhoto: null });
  });

  test("Label posts to the label's gallery without taking the main photo", async ({ page }) => {
    const { bottle, label } = await seed("AddLabel", 1, 0);
    await openAdd(page, bottle);
    const requests: Array<{ url: string }> = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/")) requests.push({ url: request.url() });
    });
    await chooser(page).setInputFiles({ name: "label.png", mimeType: "image/png", buffer: await png(90) });
    await dialog(page).getByRole("button", { name: "Label", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the label.")).toBeVisible();
    expect(requests.filter((r) => r.url.includes(`/api/expressions/${label}/photo`))).toHaveLength(1);
    expect((await counts(bottle, label)).gallery).toBe(2);
    const [hero] = await query<{ n: number }>((sql) => sql`SELECT count(*)::int AS n FROM expression_photos WHERE expression_id = ${label} AND is_hero`);
    expect(hero!.n).toBe(1);
  });

  test("a server error says Upload Failed, keeps nothing attached, and Try again sends it", async ({ page }) => {
    const { bottle, label } = await seed("AddFail", 0, 0);
    await openAdd(page, bottle);
    await page.route("**/api/bottles/*/images", (route) => route.fulfill({ json: { ok: false, error: "The server could not store that photo." } }));
    await chooser(page).setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await png() });
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Upload Failed" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveText("The server could not store that photo.");
    expect(await counts(bottle, label)).toEqual({ own: 0, gallery: 0, labelPhoto: null });
    await page.unroute("**/api/bottles/*/images");
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the bottle.")).toBeVisible();
    expect((await counts(bottle, label)).own).toBe(1);
  });

  test("an upload that does not finish says so", async ({ page }) => {
    const { bottle, label } = await seed("AddAbort", 0, 0);
    await openAdd(page, bottle);
    await page.route("**/api/bottles/*/images", (route) => route.abort());
    await chooser(page).setInputFiles({ name: "front.png", mimeType: "image/png", buffer: await png() });
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Upload Failed" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveText("The upload didn't finish.");
    expect((await counts(bottle, label)).own).toBe(0);
  });

  test("a file that is not an image, and one over the limit, are turned away with the app's own words", async ({ page }) => {
    const { bottle } = await seed("AddRefuse", 0, 0);
    await openAdd(page, bottle);
    await chooser(page).setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(dialog(page).getByRole("alert")).toHaveText("That file isn't an image.");
    await chooser(page).setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
    await expect(dialog(page).getByRole("alert")).toHaveText("That photo is over the 10 MB limit.");
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toHaveCount(0);
  });

  test("a mixed batch attaches only the good files and says how many were skipped", async ({ page }) => {
    const { bottle, label } = await seed("AddMixed", 0, 0);
    await openAdd(page, bottle);
    await chooser(page).setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: await png(60) },
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
      { name: "two.png", mimeType: "image/png", buffer: await png(120) },
    ]);
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toHaveCount(2);
    await expect(dialog(page).getByText("1 skipped.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("2 photos added to the bottle. 1 skipped.")).toBeVisible();
    expect((await counts(bottle, label)).own).toBe(2);
  });

  test("HEIC is accepted by its type, or by its name when the browser gives no type", async ({ page }) => {
    const { bottle } = await seed("AddHeic", 0, 0);
    await openAdd(page, bottle);
    await chooser(page).setInputFiles([
      { name: "a.heic", mimeType: "image/heic", buffer: Buffer.from("not really") },
      { name: "b.HEIC", mimeType: "", buffer: Buffer.from("not really") },
    ]);
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toHaveCount(2);
    await expect(dialog(page).getByText(/skipped/)).toHaveCount(0);
  });

  test("a file with no type is sent as the type its extension names, so the server takes it", async ({ page }) => {
    const { bottle, label } = await seed("AddNoType", 0, 0);
    await openAdd(page, bottle);
    let sent = "";
    await page.route("**/api/bottles/*/images", (route) => {
      sent = route.request().postDataBuffer()?.toString("latin1") ?? "";
      return route.fallback();
    });
    // Real pixels under a .heic name and no type, as Chrome and Firefox hand a HEIC over.
    await chooser(page).setInputFiles({ name: "IMG_1.heic", mimeType: "", buffer: await png() });
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the bottle.")).toBeVisible();
    expect(sent).toMatch(/filename="IMG_1\.heic"\r\nContent-Type: image\/heic/i);
    expect((await counts(bottle, label)).own).toBe(1);
  });

  test("after a batch that fails part way, Try again sends only what was not stored", async ({ page }) => {
    const { bottle, label } = await seed("AddPartial", 0, 0);
    await openAdd(page, bottle);
    const sends: string[] = [];
    let first = true;
    await page.route("**/api/bottles/*/images", (route) => {
      sends.push(route.request().postDataBuffer()?.toString("latin1") ?? "");
      if (!first) return route.fallback();
      first = false;
      // What the route answers when the second of three fails: the first is stored and said so.
      return route.fulfill({ json: { ok: false, error: "The second photo could not be stored.", imageIds: [1] } });
    });
    await chooser(page).setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: await png(60) },
      { name: "two.png", mimeType: "image/png", buffer: await png(90) },
      { name: "three.png", mimeType: "image/png", buffer: await png(120) },
    ]);
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Upload Failed" })).toBeVisible();
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("3 photos added to the bottle.")).toBeVisible();
    expect(sends).toHaveLength(2);
    expect(sends[0]).toContain('filename="one.png"');
    expect(sends[1]).not.toContain('filename="one.png"');
    expect(sends[1]).toContain('filename="two.png"');
    expect(sends[1]).toContain('filename="three.png"');
    expect((await counts(bottle, label)).own).toBe(2);
  });

  test("a batch split across destinations by a failure says where each part went", async ({ page }) => {
    const { bottle } = await seed("AddSplit", 0, 0);
    await openAdd(page, bottle);
    let first = true;
    await page.route("**/api/bottles/*/images", (route) => {
      if (!first) return route.fallback();
      first = false;
      return route.fulfill({ json: { ok: false, error: "The second photo could not be stored.", imageIds: [1] } });
    });
    await chooser(page).setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: await png(60) },
      { name: "two.png", mimeType: "image/png", buffer: await png(90) },
      { name: "three.png", mimeType: "image/png", buffer: await png(120) },
    ]);
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Upload Failed" })).toBeVisible();
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await dialog(page).getByRole("button", { name: "Label", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the bottle and 2 photos to the label.")).toBeVisible();
    await expect(dialog(page).getByText("3 photos added to the label.")).toHaveCount(0);
  });

  test("an upload finishing after the dialog was closed and reopened does not touch the new session", async ({ page }) => {
    const { bottle, label } = await seed("AddStale", 0, 0);
    await openAdd(page, bottle);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/bottles/*/images", async (route) => {
      await held;
      await route.fallback();
    });
    await chooser(page).setInputFiles({ name: "slow.png", mimeType: "image/png", buffer: await png(60) });
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    // Reopen in place: a page load would drop the component and its pending upload.
    await gallery(page).getByRole("button", { name: "Add photo", exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    await chooser(page).setInputFiles({ name: "other.png", mimeType: "image/png", buffer: await png(90) });
    await expect(dialog(page).getByRole("button", { name: "Bottle", exact: true })).toBeVisible();
    release();
    // The old upload is stored, but the new session's photo was never sent and must not be shown as added.
    await expect.poll(async () => (await counts(bottle, label)).own).toBe(1);
    await expect(dialog(page).getByRole("button", { name: "Bottle", exact: true })).toBeVisible();
    await expect(dialog(page).getByText(/added to the/)).toHaveCount(0);
  });

  test("a dropped file is taken", async ({ page }) => {
    const { bottle } = await seed("AddDrop", 0, 0);
    await openAdd(page, bottle);
    const bytes = [...(await png())];
    const transfer = await page.evaluateHandle((data) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(data)], "dropped.png", { type: "image/png" }));
      return dt;
    }, bytes);
    await dialog(page).getByText("Drop photos here").dispatchEvent("drop", { dataTransfer: transfer });
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toBeVisible();
  });

  test("pasting on the page does nothing; pasting inside the dialog stages the image", async ({ page }) => {
    const { bottle } = await seed("AddPaste", 0, 0);
    await page.goto(`/bottles/${bottle}`);
    let posted = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/")) posted += 1;
    });
    await pasteImage(page, "body");
    await page.waitForTimeout(500);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(posted).toBe(0);
    await gallery(page).getByRole("button", { name: "Add photo", exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    await pasteImage(page, '[role="dialog"]');
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toBeVisible();
    expect(posted).toBe(0);
  });

  test("a link is staged first and previewed, then attached by its token", async ({ page }) => {
    const { bottle, label } = await seed("AddLink", 0, 0);
    // The link guard rightly refuses a local address, so a photo is staged straight into the folder the stage route reads.
    const token = randomUUID();
    await mkdir(path.join(UPLOADS, "staging"), { recursive: true });
    await writeFile(path.join(UPLOADS, "staging", `${ownerKey(adminId)}.${token}.png`), await png(200));
    await openAdd(page, bottle);
    await page.route("**/api/photos/stage", (route) =>
      route.request().method() === "POST" ? route.fulfill({ json: { ok: true, token, previewUrl: `/api/photos/stage?token=${token}` } }) : route.fallback(),
    );
    await dialog(page).getByRole("textbox", { name: "Link to a photo" }).fill("https://example.com/bottle.png");
    await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog(page).getByRole("img", { name: "Photo accepted" })).toBeVisible();
    await expect(dialog(page).locator("img[src*='/api/photos/stage']")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the bottle.")).toBeVisible();
    expect((await counts(bottle, label)).own).toBe(1);
  });

  test("choosing a file while a link check is pending keeps the file; the late link result is ignored", async ({ page }) => {
    const { bottle, label } = await seed("AddLinkRace", 0, 0);
    const token = randomUUID();
    await mkdir(path.join(UPLOADS, "staging"), { recursive: true });
    await writeFile(path.join(UPLOADS, "staging", `${ownerKey(adminId)}.${token}.png`), await png(200));
    await openAdd(page, bottle);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/photos/stage", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await held;
      await route.fulfill({ json: { ok: true, token, previewUrl: `/api/photos/stage?token=${token}` } });
    });
    await dialog(page).getByRole("textbox", { name: "Link to a photo" }).fill("https://example.com/bottle.png");
    await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
    await chooser(page).setInputFiles({ name: "local.png", mimeType: "image/png", buffer: await png(60) });
    await expect(dialog(page).getByRole("button", { name: "Bottle", exact: true })).toBeVisible();
    release();
    await page.waitForTimeout(500);
    await expect(dialog(page).locator("img[src*='/api/photos/stage']")).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "Bottle", exact: true }).click();
    await expect(dialog(page).getByText("1 photo added to the bottle.")).toBeVisible();
    expect((await counts(bottle, label)).own).toBe(1);
  });

  test("a link that is not a photo, and one that cannot be reached, say which", async ({ page }) => {
    const { bottle } = await seed("AddBadLink", 0, 0);
    await openAdd(page, bottle);
    const link = dialog(page).getByRole("textbox", { name: "Link to a photo" });
    await page.route("**/api/photos/stage", (route) => route.fulfill({ json: { ok: false, warning: "The link is a web page, not a photo." } }));
    await link.fill("https://example.com/page");
    await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog(page).getByRole("alert")).toHaveText("That link isn't a photo.");
    await page.unroute("**/api/photos/stage");
    await page.route("**/api/photos/stage", (route) => route.fulfill({ json: { ok: false, warning: "Could not download the link." } }));
    await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog(page).getByRole("alert")).toHaveText("We couldn't reach that link.");
  });
});

test.describe("Manage photos", () => {
  const photos = (page: Page) => page.getByRole("dialog", { name: "Manage photos" }).locator("ul:has(> li[draggable]) > li");

  test("each tile says whose photo it is, in words", async ({ page }) => {
    const { bottle } = await seed("Badges", 1, 1);
    await page.goto(`/bottles/${bottle}`);
    await openManage(page);
    await expect(photos(page)).toHaveCount(2);
    await expect(photos(page).nth(0).getByText("Your bottle photo", { exact: true })).toBeVisible();
    await expect(photos(page).nth(1).getByText("Label photo", { exact: true })).toBeVisible();
  });

  test("the arrows move a photo, and the order is still there after a reload", async ({ page }) => {
    const { bottle, ownFiles, labelFiles } = await seed("Arrows", 1, 1);
    await page.goto(`/bottles/${bottle}`);
    await openManage(page);
    await photos(page).nth(1).getByRole("button", { name: "Move earlier" }).click({ force: true });
    await expect(photos(page).nth(0).getByText("Label photo", { exact: true })).toBeVisible();
    await expect(gallery(page).locator(".fg-photo img").first()).toHaveAttribute("src", new RegExp(labelFiles[0]!), { timeout: 10_000 });
    await expect.poll(async () => (await query<{ n: number }>((sql) => sql`SELECT count(*)::int AS n FROM bottle_photo_layout WHERE bottle_id = ${bottle}`))[0]!.n).toBeGreaterThan(0);
    await page.reload();
    await openManage(page);
    await expect(photos(page).nth(0).getByText("Label photo", { exact: true })).toBeVisible();
    expect(ownFiles).toHaveLength(1);
  });

  test("dragging reorders, and the order is still there after a reload", async ({ page }) => {
    const { bottle, labelFiles } = await seed("Drag", 2, 0);
    await page.goto(`/bottles/${bottle}`);
    await openManage(page);
    await photos(page).nth(1).dragTo(photos(page).nth(0));
    await expect(gallery(page).locator(".fg-photo img").first()).toHaveAttribute("src", new RegExp(labelFiles[1]!), { timeout: 10_000 });
    await page.reload();
    await expect(gallery(page).locator(".fg-photo img").first()).toHaveAttribute("src", new RegExp(labelFiles[1]!));
  });

  test("Make main, Hide on a label photo and Remove on your own keep working", async ({ page }) => {
    const { bottle, label } = await seed("Actions", 2, 1);
    await page.goto(`/bottles/${bottle}`);
    await openManage(page);
    await expect(photos(page).nth(0).getByRole("button", { name: "Hide for this bottle" })).toHaveCount(0);
    await expect(photos(page).nth(1).getByRole("button", { name: "Remove photo" })).toHaveCount(0);
    await photos(page).nth(2).getByRole("button", { name: "Make main" }).click({ force: true });
    await expect(photos(page).nth(0).getByText("Main", { exact: true })).toBeVisible();
    await photos(page).nth(0).getByRole("button", { name: "Hide for this bottle" }).click({ force: true });
    await expect(page.getByRole("region", { name: "Hidden photos" })).toBeVisible();
    await expect(photos(page)).toHaveCount(2);
    await photos(page).filter({ hasText: "Your bottle photo" }).getByRole("button", { name: "Remove photo" }).click({ force: true });
    await expect(photos(page)).toHaveCount(1);
    expect((await counts(bottle, label)).own).toBe(0);
  });
});
