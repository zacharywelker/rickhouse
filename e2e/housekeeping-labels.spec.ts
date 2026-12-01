import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/auth";
import { resetDatabase } from "./support/db";
import { bottleCount, labelMergeLog, labelRow, olderNames, seedLabelsField } from "./support/housekeeping-labels";
import { assertThrowawayDatabase } from "./support/tournament-field";

test.beforeAll(async () => {
  // Before resetDatabase(), which wipes whatever DATABASE_URL names.
  assertThrowawayDatabase();
  await resetDatabase();
  await seedLabelsField();
});

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

const LABELS = "/housekeeping?dup=labels";
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The card for a pair, found by one of its names. */
const card = (page: Page, name: string) => page.getByRole("group", { name: new RegExp(`^Likely duplicates: .*${escape(name)}`) });
const kindTab = (page: Page, name: RegExp) => page.getByRole("navigation", { name: "Kinds of duplicate" }).getByRole("link", { name });
const notice = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text });

test("the Labels tab lists near-identical labels of one brand, and not other brands' or different numbers", async ({ page }) => {
  await page.goto(LABELS);
  await expect(card(page, "Zed Reserve Bourbon")).toContainText("Same name once “Bourbon” is dropped");
  await expect(card(page, "Fable Casks")).toBeVisible();
  await expect(card(page, "Echo Rye Straight")).toBeVisible();
  // "Zed Reserve" under another brand and "Quill 10" / "Quill 12" never pair.
  await expect(card(page, "Quill")).toHaveCount(0);
  await expect(page.getByRole("group", { name: /^Likely duplicates:/ })).toHaveCount(3);
  await expect(kindTab(page, /^Labels/)).toContainText("3");
  // With no kind chosen, the section opens on the first kind with something to review: Labels.
  await page.goto("/housekeeping");
  await expect(card(page, "Zed Reserve Bourbon")).toBeVisible();
});

test("the card keeps the label with more bottles, ticks the fact it lacks and leaves a conflict for you", async ({ page }) => {
  await page.goto(LABELS);
  const zed = card(page, "Zed Reserve Bourbon");
  await expect(zed).toContainText("Merging moves 1 bottle and 2 older names to Zed Reserve");
  await expect(zed.getByRole("checkbox", { name: /MSRP: \$55\.00/ })).toBeChecked();
  const proof = zed.getByRole("checkbox", { name: /Proof: 101/ });
  await expect(proof).not.toBeChecked();
  await expect(zed).toContainText("replaces 100");
  // Nothing is left behind here, so the card does not say so.
  await expect(zed).not.toContainText("Not carried over");
  // Choosing the other label to keep flips what is offered.
  await zed.getByText("Zed Reserve Bourbon", { exact: true }).first().click();
  await expect(zed).toContainText("to Zed Reserve Bourbon");
  await expect(zed.getByRole("checkbox", { name: /Proof: 100/ })).not.toBeChecked();
});

test("merging with the proof ticked carries it over, moves bottles and names, logs it and removes the other label", async ({ page }) => {
  await page.goto(LABELS);
  const zed = card(page, "Zed Reserve Bourbon");
  await zed.getByRole("checkbox", { name: /Proof: 101/ }).check();
  await zed.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(zed).toContainText("This can’t be undone.");
  await zed.getByRole("button", { name: "Yes, merge" }).click();
  await expect(notice(page, /Merged “Zed Reserve Bourbon” into “Zed Reserve”/)).toBeVisible();
  await expect(card(page, "Zed Reserve Bourbon")).toHaveCount(0);

  expect(await labelRow("Lbl Home", "Zed Reserve Bourbon")).toBeNull();
  const kept = await labelRow("Lbl Home", "Zed Reserve");
  expect(Number(kept!.proof)).toBe(101);
  expect(Number(kept!.msrp)).toBe(55);
  expect(await bottleCount("Lbl Home", "Zed Reserve")).toBe(3);
  expect(await olderNames("Lbl Home", "Zed Reserve")).toEqual(["Zed Old", "Zed Reserve Bourbon"]);
  // The same name under another brand is untouched.
  expect(await labelRow("Lbl Away", "Zed Reserve")).not.toBeNull();
  const [log] = await labelMergeLog();
  expect(log).toMatchObject({ survivor_name: "Zed Reserve", removed_name: "Zed Reserve Bourbon" });
  expect(log!.adopted.sort()).toEqual(["msrp", "proof"]);
  expect(log!.moved).toEqual(expect.arrayContaining([{ label: "bottles", count: 1 }]));
  await expect(kindTab(page, /^Labels/)).toContainText("2");
});

test("Not a duplicate removes the pair and it is still gone after a reload", async ({ page }) => {
  await page.goto(LABELS);
  await card(page, "Fable Casks").getByRole("button", { name: "Not a duplicate" }).click();
  await expect(notice(page, /Marked as different/)).toBeVisible();
  await page.reload();
  await expect(card(page, "Fable Casks")).toHaveCount(0);
  expect(await labelRow("Lbl Twin", "Fable Cask")).not.toBeNull();
  expect(await labelRow("Lbl Twin", "Fable Casks")).not.toBeNull();
});

test("merging a pair that was already merged in another tab says so, and changes nothing more", async ({ page, context }) => {
  const other = await context.newPage();
  await page.goto(LABELS);
  await other.goto(LABELS);
  const first = card(page, "Echo Rye Straight");
  await first.getByRole("button", { name: "Merge", exact: true }).click();
  await first.getByRole("button", { name: "Yes, merge" }).click();
  await expect(notice(page, /Merged “/)).toBeVisible();

  const stale = card(other, "Echo Rye Straight");
  await stale.getByRole("button", { name: "Merge", exact: true }).click();
  await stale.getByRole("button", { name: "Yes, merge" }).click();
  await expect(stale.getByRole("alert")).toContainText("already been merged");
  // One label of the two is left, with both labels' bottles.
  const left = [await labelRow("Lbl Stale", "Echo Rye"), await labelRow("Lbl Stale", "Echo Rye Straight")].filter((row) => row !== null);
  expect(left).toHaveLength(1);
  expect((await bottleCount("Lbl Stale", "Echo Rye")) + (await bottleCount("Lbl Stale", "Echo Rye Straight"))).toBe(2);
});
