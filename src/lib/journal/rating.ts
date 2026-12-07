// Palette D: Ember to leaf. Each stop is [rating, red, green, blue].
const RATING_STOPS = [
  [0, 110, 18, 24],
  [2, 181, 48, 42],
  [4, 224, 102, 42],
  [6, 237, 178, 51],
  [8, 180, 212, 74],
  [10, 127, 227, 141],
] as const;

/** Interpolate the rating palette in RGB, clamping to the meter's range. */
export function ratingColor(value: number): string {
  const clamped = Math.max(0, Math.min(10, value));
  for (let i = 1; i < RATING_STOPS.length; i++) {
    const [end, ...to] = RATING_STOPS[i]!;
    if (clamped <= end) {
      const [start, ...from] = RATING_STOPS[i - 1]!;
      const fraction = (clamped - start) / (end - start);
      const channels = from.map((channel, index) => Math.round(channel + (to[index]! - channel) * fraction));
      return `rgb(${channels.join(",")})`;
    }
  }
  return "rgb(127,227,141)";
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
