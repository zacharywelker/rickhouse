import type { Location } from "@/lib/places";

/** A place with a city: the only kind that is looked up. */
export type PinRequest = Location & { city: string };

const same = (a: Location, b: Location) => a.city === b.city && a.state === b.state && a.country === b.country;

/**
 * What a save does about a row's pin. A pin belongs to its place text, so any change to the (already normalised) city, state or
 * country clears it; a lookup is asked for only when there is a city and the place is new or changed. An online store has no pin:
 * it is cleared and never looked up.
 */
export function placeChange(
  before: Location | null,
  after: Location,
  options: { online?: boolean } = {},
): { clear: boolean; lookup: boolean } {
  const changed = before !== null && !same(before, after);
  if (options.online === true) return { clear: before !== null, lookup: false };
  return { clear: changed, lookup: after.city !== null && (before === null || changed) };
}

/** The `pin` field of a successful save: the place to look up, or nothing. */
export function pinFor(change: { lookup: boolean }, place: Location): { pin?: PinRequest } {
  return change.lookup && place.city !== null ? { pin: { ...place, city: place.city } } : {};
}
