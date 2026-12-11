import { normalizeLocation, US_STATES, type Location } from "@/lib/places";

/** A formatted US postal address has a state abbreviation before the ZIP. */
export function placeFromAddress(address: string): Location {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  const country = parts.at(-1);
  if (!country || !/^(United States(?: of America)?|U\.?S\.?A?\.?)$/i.test(country)) return normalizeLocation({});

  const postal = parts.at(-2)?.match(/^([A-Z]{2})\s+\d{5}(?:-\d{4})?$/i);
  const state = postal && US_STATES[postal[1]!.toUpperCase()];
  if (!state || parts.length < 4) return normalizeLocation({ country });
  return normalizeLocation({ city: parts.at(-3), state, country });
}
