import { expect, type Page } from "@playwright/test";
import { composerPanel } from "./journal";

/** From a bottle page, log a tasting the way a person does now: "Log a tasting" opens the Journal with this bottle chosen. */
export async function logTasting(page: Page, { nose, rating, bottleId }: { nose: string; rating?: string; bottleId?: string }): Promise<void> {
  await page.getByRole("link", { name: "Log a tasting", exact: true }).click();
  await expect(page).toHaveURL(bottleId ? new RegExp(`/journal\\?pour=${bottleId}(&|$)`) : /\/journal\?pour=\d+/);
  const panel = composerPanel(page);
  await expect(panel.getByTestId("bottle-chip")).toBeVisible();
  if (rating) await setRating(page, rating);
  await panel.getByRole("button", { name: "+ Nose", exact: true }).click();
  await panel.getByRole("textbox", { name: "Nose" }).fill(nose);
  await panel.getByRole("button", { name: "Save pour", exact: true }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
}

/** The rating number is a button; clicking it turns it into a box to type a value into. */
export async function setRating(page: Page, value: string): Promise<void> {
  const panel = composerPanel(page);
  await panel.getByRole("button", { name: /^Rating .*Click to type a value$/ }).click();
  const typed = panel.getByRole("textbox", { name: "Rating, 0 to 10" });
  await typed.fill(value);
  await typed.press("Enter");
  // The rating is a slider in the composer and in edit mode alike (one RatingMeter); the number button only types into it.
  await expect(panel.getByRole("slider", { name: "Rating" })).toHaveAttribute("aria-valuenow", value);
}
