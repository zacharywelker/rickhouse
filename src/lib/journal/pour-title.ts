/** What the writing area is called at this local time of day (owner, 2026-12-07): the hour decides, in the viewer's own clock. */
export function pourTitle(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return "This morning’s pour";
  if (hour >= 11 && hour < 17) return "Today’s pour";
  if (hour >= 17 && hour < 21) return "This evening’s pour";
  return "Tonight’s pour";
}

/** The neutral title the server and the first client render show: the server cannot know the viewer's clock. */
export const NEUTRAL_POUR_TITLE = "Today’s pour";
