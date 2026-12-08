/** Resolve integer stops and fractional sRGB mixes in CSS so the theme can change live. */
export function ratingColor(value: number): string {
  const rating = Number.isNaN(value) ? 10 : Math.max(0, Math.min(10, value));
  const lower = Math.floor(rating);
  if (rating === lower) return `var(--rating-${lower})`;

  const upperWeight = (rating - lower) * 100;
  return `color-mix(in srgb, var(--rating-${lower}), var(--rating-${lower + 1}) ${upperWeight}%)`;
}

/** Round to the nearest half step; an invalid numeric input clears the rating. */
export function snapRating(raw: number): number | null {
  if (Number.isNaN(raw)) return null;
  return Math.round(Math.max(0, Math.min(10, raw)) * 2) / 2;
}

/** Keyboard changes for the meter; undefined leaves the key to its caller. */
export function meterKey(value: number | null, key: string): number | null | undefined {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return snapRating((value ?? 0) + 0.5);
    case "ArrowLeft":
    case "ArrowDown":
      return snapRating((value ?? 0) - 0.5);
    case "Home": return 0;
    case "End": return 10;
    case "Delete":
    case "Backspace": return null;
    default: return undefined;
  }
}

/** Convert a track-relative pointer fraction to a bounded half-step rating. */
export function meterPoint(fraction: number): number {
  return snapRating(fraction * 10) ?? 0;
}

export type RatingInput =
  | { kind: "clear" }
  | { kind: "invalid" }
  | { kind: "value"; value: number; note: "top" | "bottom" | "rounded" | null };

// A plain decimal only: "5abc", "4,5", "1e1" and "0x5" are not ratings (parseFloat would read the first digits of each).
const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** Read the number box strictly: empty clears, anything not a plain number is invalid, out-of-range values clamp with a note. */
export function parseRatingInput(text: string): RatingInput {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "clear" };
  if (!PLAIN_NUMBER.test(trimmed)) return { kind: "invalid" };
  const raw = Number(trimmed);
  const value = snapRating(raw) ?? 0;
  const note = raw > 10 ? "top" : raw < 0 ? "bottom" : raw !== value ? "rounded" : null;
  return { kind: "value", value, note };
}
