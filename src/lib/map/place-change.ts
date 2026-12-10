import type { Location } from "@/lib/places";
import { isPinnable } from "./pinnable";

/** A place with a city: the only kind that is looked up. */
export type PinRequest = Location & { city: string };

/** A row's place as it was before a save; for a store, also whether it was online. */
export type PreviousPlace = Location & { isOnline?: boolean };

const same = (a: Location, b: Location) => a.city === b.city && a.state === b.state && a.country === b.country;

/**
 * What a save does about a row's pin. A pin belongs to its place text, so any change to the (already normalised) city, state or
 * country clears it; a lookup is asked for only when there is a city and the place is new or changed, or the store was online and
 * is not any more (its pin was cleared when it went online and its place text never changed). An online store has no pin: it is
 * cleared and never looked up.
 */
export function placeChange(
  before: PreviousPlace | null,
  after: Location,
  options: { online?: boolean } = {},
): { clear: boolean; lookup: boolean } {
  const changed = before !== null && !same(before, after);
  if (options.online === true) return { clear: before !== null, lookup: false };
  const wasOnline = before?.isOnline === true;
  return { clear: changed, lookup: after.city !== null && (before === null || changed || wasOnline) };
}

/** The `pin` field of a successful save: the place to look up, or nothing. */
export function pinFor(change: { lookup: boolean }, place: Location): { pin?: PinRequest } {
  return change.lookup && place.city !== null ? { pin: { ...place, city: place.city } } : {};
}

/**
 * Whether a housekeeping merge that copies `fields` onto the surviving row changes its place, so the survivor's old pin (made for the
 * place it had) no longer matches and must be cleared in the same update.
 */
export function adoptionMovesPlace(kind: string, fields: readonly string[]): boolean {
  return isPinnable(kind) && fields.some((field) => field === "city" || field === "state" || field === "country");
}
