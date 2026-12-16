import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase, RICH_BRAND, seedRichField } from "./support/tournament-field";

/**
 * The combined bottle and label sheet. So far: the photo slot's menu and tags (Task 7), run on the Add page with a chosen label,
 * because that is the page that has the slot today. The cases on stored photos (edit mode, a label that is read-only) come with the
 * sheet page.
 */

let png: Buffer;

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  png = await sharp({ create: { width: 90, height: 120, channels: 3, background: "#aa5500" } }).png().toBuffer();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

/** Two photos added on a chosen label: both start as bottle photos, the second one is "Photo 2". */
async function twoNewPhotos(page: Page) {
  await page.goto("/bottles/add?expression=1&look=new");
  const files = page.getByLabel("Photo files");
  await files.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "First photo" })).toBeVisible();
  await files.setInputFiles({ name: "b.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Photo 2" })).toBeVisible();
}

const thumb = (page: Page, name: string) => page.getByRole("list", { name: "More photos" }).getByRole("listitem").filter({ has: page.getByRole("img", { name }) });

test("thumbnails carry LABEL and BOTTLE tags", async ({ page }) => {
  await twoNewPhotos(page);
  await expect(thumb(page, "Photo 2")).toContainText("BOTTLE");
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "To label" }).click();
  await expect(thumb(page, "Photo 2").getByText("LABEL", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add another photo" }).first().getByText("BOTTLE", { exact: true })).toBeVisible();
});

test("right-clicking a photo added on this page offers Set as hero photo, To label, and Remove", async ({ page }) => {
  await twoNewPhotos(page);
  await page.getByRole("img", { name: "Photo 2" }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Set as hero photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "To label" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Remove" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "To bottle" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Make hero|Attach to/ })).toHaveCount(0);
});

test("nothing under the photos is a Make hero button", async ({ page }) => {
  await twoNewPhotos(page);
  // The menu is portalled and closed, so any button found with the slot's photos is a button under them.
  await expect(page.getByRole("button", { name: /hero/i })).toHaveCount(0);
});

test("Shift+F10 on a thumbnail opens the same menu", async ({ page }) => {
  await twoNewPhotos(page);
  // Keyboard only: the menu opens for the focused thumbnail's own button.
  await page.getByRole("button", { name: "Remove photo 2" }).focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Set as hero photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "To label" })).toBeVisible();
});

test("the search still groups results and shows category counts", async ({ page }) => {
  // Labels in three categories (Bourbon, Rye, Single Malt) under the brand "Rh", on top of the one seeded label.
  await seedRichField();
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  const chips = page.getByRole("group", { name: "Category" });
  await expect(page.getByRole("group", { name: "Newest labels" })).toBeVisible();
  await expect(chips.getByRole("button", { name: /^All \d+$/ })).toBeVisible();
  // Typing a brand regroups the results under "Your labels" and counts them per category.
  await search.fill(RICH_BRAND);
  await expect(page.getByRole("group", { name: "Your labels" })).toBeVisible();
  const bourbon = chips.getByRole("button", { name: /^Bourbon \d+$/ });
  await expect(bourbon).toBeVisible();
  await expect(chips.getByRole("button", { name: /^Rye \d+$/ })).toBeVisible();
  // A category chip narrows the list and stays pressed.
  await bourbon.click();
  await expect(bourbon).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("option", { name: /Ivesham/ })).toBeHidden();
});
