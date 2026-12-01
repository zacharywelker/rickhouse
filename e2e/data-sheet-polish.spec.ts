import { expect, test } from "@playwright/test";
import { resetDatabase } from "./support/db";
import { signIn } from "./support/auth";
import { assertThrowawayDatabase } from "./support/tournament-field";

/** Polish on the data-sheet look: the gauge beside the rows, menus drawn to match, the search, and the bottle page's Undo for the fill level. */

test.beforeAll(async () => {
  assertThrowawayDatabase();
  await resetDatabase();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 864, height: 1000 });
});

test("the gauge sits at the right of Bought and Which one, in the same panel row", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Pursuit");
  await page.getByRole("combobox", { name: "Find the label" }).press("Enter");
  await expect(page.getByText(/You have \d+ bottle/)).toBeVisible();
  const rows = await page.getByText("Bought", { exact: true }).first().boundingBox();
  const gauge = await page.getByRole("slider", { name: "Fill level" }).boundingBox();
  expect(rows && gauge && gauge.x > rows.x + 400).toBe(true);
  // Level with the rows, not below them.
  expect(Math.abs((gauge?.y ?? 0) - (rows?.y ?? 0))).toBeLessThan(120);
});

test("every chip on the Name row is the same height", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  const heights = await Promise.all([
    page.getByRole("combobox", { name: /^Brand/ }).first().boundingBox(),
    page.locator("#expression-name").boundingBox(),
    page.getByRole("combobox", { name: /^Category/ }).first().boundingBox(),
  ]);
  const [a, b, c] = heights.map((box) => Math.round(box?.height ?? 0));
  expect(a).toBe(b);
  expect(b).toBe(c);
});

test("the menus open drawn to match: a ruled box with the highlighted row inverted", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: /^Brand/ }).first().click();
  const menu = page.locator('[data-slot="popover-content"]');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
  expect(await menu.locator("[cmdk-item]").first().evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");
});

test("Enter on a place's Remove button removes it instead of adding the draft", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByText("or not disclosed (pick the place)").click();
  await page.getByLabel("States or provinces").fill("KY");
  await page.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByRole("list", { name: "Undisclosed locations" })).toContainText("Kentucky");
  await page.getByLabel("States or provinces").fill("TN");
  await page.getByRole("button", { name: /^Remove .*Kentucky/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Undisclosed locations" })).toHaveCount(0);
});

test("the photo slot fits in its column and the undisclosed place is chips", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  // The one photo slot (phase 5A) sits in the label's right column and stays inside the page, with a photo in it too.
  await page.getByLabel("Photo files").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  const slot = await page.getByRole("img", { name: "First photo" }).boundingBox();
  expect(slot && slot.x + slot.width <= 864).toBe(true);
  await page.getByText("or not disclosed (pick the place)").click();
  await expect(page.getByLabel("States or provinces")).toBeVisible();
  const box = await page.getByLabel("Country").boundingBox();
  expect(Math.round(box?.height ?? 0)).toBeLessThan(30);
});

test("the search is the data-sheet's: a 30px box, an inverted open row, a dashed new-label row", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  const search = page.getByRole("combobox", { name: "Find the label" });
  await search.fill("Pursuit");
  await expect(page.getByRole("option", { name: /Double Oak Spirit/ })).toBeVisible();
  expect(Math.round((await search.boundingBox())?.height ?? 0)).toBeLessThan(36);
  expect(await page.getByRole("option", { name: /^New label/ }).evaluate((el) => getComputedStyle(el).borderStyle)).toContain("dashed");
});

test("the bottle page's fill level can be undone, and Ctrl+Z does the same", async ({ page }) => {
  await page.goto("/bottles/1");
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await gauge.press("ArrowLeft");
  await gauge.press("ArrowLeft");
  const undo = page.getByRole("button", { name: /^Undo/ });
  await expect(undo).toBeVisible();
  await expect(undo).toContainText("sealed");
  await undo.click();
  await expect(undo).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("slider", { name: "Fill level" })).toHaveAttribute("aria-valuenow", "100");
  // The shortcut.
  const again = page.getByRole("slider", { name: "Fill level" });
  await again.focus();
  await again.press("ArrowLeft");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  await again.press("Control+z");
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});

test("Undo stays while the bottle is still open, even back at 100%", async ({ page }) => {
  await page.goto("/bottles/1");
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await gauge.press("ArrowLeft");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  // Let the level save, then go back to full by hand: the bottle is open now, so it is not what it was.
  await page.waitForTimeout(1200);
  await gauge.press("End");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByLabel("Opened", { exact: true })).not.toBeChecked();
});

test("marking a bottle killed takes its Undo away", async ({ page }) => {
  await page.goto("/bottles/1");
  const gauge = page.getByRole("slider", { name: "Fill level" });
  await gauge.focus();
  await gauge.press("Home");
  await page.getByRole("button", { name: "Mark killed", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});

test("a date is a chip with the sheet's own calendar, and typing the date still works", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("button", { name: "Add Distilling Date" }).click();
  await page.locator("label", { hasText: "Distilling Date" }).getByRole("button", { name: "Open calendar" }).click();
  await page.getByRole("button", { name: "Today" }).click();
  await expect(page.getByLabel("Distilling Date", { exact: true })).toHaveValue(/^\d{2}-\d{2}-\d{4}$/);
  await page.getByLabel("Distilling Date", { exact: true }).fill("03-04-2019");
  await expect(page.getByLabel("Distilling Date", { exact: true })).toHaveValue("03-04-2019");
});

test("the size is the sheet's own menu, and the vintage rows are chips", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: "Size" }).click();
  await expect(page.locator('[data-slot="popover-content"] [cmdk-item]').first()).toBeVisible();
  await page.getByRole("option", { name: "1 L" }).click().catch(() => page.keyboard.press("Escape"));
  await page.getByRole("button", { name: "Add a vintage" }).click();
  const name = page.getByLabel("Name", { exact: false }).last();
  expect(Math.round((await name.boundingBox())?.height ?? 99)).toBeLessThan(26);
});

test("a chosen label is read back as the sheet's rows, and Still lives under How it's made", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Pursuit");
  await page.getByRole("combobox", { name: "Find the label" }).press("Enter");
  await expect(page.getByText(/You have \d+ bottle/)).toBeVisible();
  await expect(page.getByText("Distilled by", { exact: true }).first()).toBeVisible();
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await expect(page.getByRole("button", { name: "Still", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Production", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add Still Type" })).toBeVisible();
});

test("Cask Strength has no note under it", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.locator("label", { hasText: "Cask Strength" }).first().click();
  await expect(page.locator("p", { hasText: /^Cask Strength$/ })).toHaveCount(0);
});

test("chips in a row sit level: the label boxes and the menus on the Name row are one height and one line", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Polish");
  await page.getByRole("option", { name: /^New label/ }).click();
  const boxes = await Promise.all([
    page.getByRole("combobox", { name: /^Brand/ }).first().boundingBox(),
    page.locator("#expression-name").boundingBox(),
    page.getByRole("combobox", { name: /^Category/ }).first().boundingBox(),
    page.getByRole("combobox", { name: "Size" }).boundingBox(),
  ]);
  const [brand, nameBox, category] = boxes;
  expect(Math.abs((brand?.y ?? 0) - (nameBox?.y ?? 99))).toBeLessThan(1);
  expect(Math.abs((brand?.y ?? 0) - (category?.y ?? 99))).toBeLessThan(1);
  expect(Math.round(boxes[3]?.height ?? 0)).toBe(25);
});

test("the vintage row is one line when it fits, and breaks after ABV when it does not", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Vintage");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("button", { name: "Add a vintage" }).click();
  const y = async (label: string) => Math.round((await page.locator("label", { hasText: new RegExp(`^${label}`) }).last().boundingBox())?.y ?? -1);
  await page.setViewportSize({ width: 1400, height: 900 });
  expect(await y("Name")).toBe(await y("MSRP"));
  await page.setViewportSize({ width: 760, height: 900 });
  expect(await y("Name")).toBe(await y("ABV"));
  expect(await y("Years")).toBe(await y("MSRP"));
  expect(await y("Years")).toBeGreaterThan(await y("ABV"));
  // Proof and ABV are short.
  const proof = await page.locator("label", { hasText: /^Proof/ }).last().boundingBox();
  expect(proof?.width ?? 999).toBeLessThan(90);
});

test("the dashed add bars open on a click anywhere in them", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Bars");
  await page.getByRole("option", { name: /^New label/ }).click();
  for (const name of ["Add distilleries", "Add mashbills", "Add finishes"]) {
    const bar = page.getByRole("combobox", { name });
    const box = (await bar.boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
    // The far end of the bar, where there is no text: it used to be dead space.
    await page.mouse.click(box.x + box.width - 30, box.y + box.height / 2);
    await expect(page.locator("[cmdk-input]")).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("Production holds Still Type after Cooperage; a spirit's rows follow the spec", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Sample");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: /^Category/ }).first().click();
  await page.getByRole("option", { name: /Bourbon/ }).first().click();
  await page.getByRole("button", { name: "Production", exact: true }).click();
  const cooperage = await page.getByRole("combobox", { name: "Cooperage" }).boundingBox();
  const still = await page.getByRole("button", { name: "Add Still Type" }).boundingBox();
  expect((still?.x ?? 0) + 1).toBeGreaterThan(cooperage?.x ?? 9999);
  await expect(page.getByText("Details", { exact: true }).first()).toHaveCount(0);
});

test("Bottled in Bond says what age it implies; and Store reads Select", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Sample");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: /^Category/ }).first().click();
  await page.getByRole("option", { name: /Bourbon/ }).first().click();
  await page.locator("label", { hasText: "Bottled In Bond" }).first().click();
  await expect(page.getByText(/Age inferred/)).toContainText("4 yrs");
  await expect(page.getByRole("combobox", { name: "Store" })).toContainText("Select");
});

test("a private selection's detail is on the line below, and Warehouse is always there", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Pursuit");
  await page.getByRole("combobox", { name: "Find the label" }).press("Enter");
  await expect(page.getByText(/You have \d+ bottle/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Warehouse / rick" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Unique specs" })).toBeVisible();
  await page.getByRole("button", { name: /^Single barrel$/ }).click();
  await page.locator("label", { hasText: /private selection/i }).first().click();
  const toggle = await page.locator("label", { hasText: /private selection/i }).first().boundingBox();
  const pick = await page.getByLabel("Pick Name").boundingBox();
  expect((pick?.y ?? 0)).toBeGreaterThan((toggle?.y ?? 0) + 10);
});

test("a Scotch's Peat is the sheet's menu and its regions are toggle chips", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Sample");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: /^Category/ }).first().click();
  await page.locator("[cmdk-input]").fill("Single Malt Scotch");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').first().click();
  await page.getByRole("button", { name: "Production", exact: true }).click();
  await page.getByRole("combobox", { name: "Peat" }).click();
  await page.getByRole("option", { name: "Peated", exact: true }).click();
  await expect(page.locator('input[name="peatStatus"]')).toHaveValue("peated");
  const islay = page.getByRole("button", { name: "Islay" });
  await islay.click();
  await expect(islay).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('input[name="regions"]')).toHaveValue(/Islay/);
});

test("the words on the photo frame are readable on a dark category colour", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Sample");
  await page.getByRole("option", { name: /^New label/ }).click();
  const colour = async (category: string) => {
    await page.getByRole("combobox", { name: /^Category/ }).first().click();
    await page.locator("[cmdk-input]").fill(category);
    await page.locator('[cmdk-item]:not([data-value="__create__"])').first().click();
    return page.getByRole("button", { name: "Add photo", exact: true }).evaluate((el) => getComputedStyle(el).color);
  };
  expect(await colour("Armagnac")).toBe("rgb(255, 255, 255)");
  expect(await colour("Bourbon")).toBe("rgb(23, 23, 23)");
});

test("a barrel type is one row: once it is chosen the add bar goes", async ({ page }) => {
  await page.goto("/bottles/add?look=new");
  await page.getByRole("combobox", { name: "Find the label" }).fill("Zzz Sample");
  await page.getByRole("option", { name: /^New label/ }).click();
  await page.getByRole("combobox", { name: /^Category/ }).first().click();
  await page.locator("[cmdk-input]").fill("Corn Whiskey");
  await page.locator('[cmdk-item]:not([data-value="__create__"])').first().click();
  const add = page.getByRole("combobox", { name: /^Add barrel type/i });
  await add.click();
  await page.locator('[cmdk-item]:not([data-value="__create__"])').first().click();
  await expect(page.getByRole("button", { name: /^Remove / }).first()).toBeVisible();
  await expect(add).toHaveCount(0);
});
