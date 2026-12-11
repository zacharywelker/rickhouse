import { HOME_COUNTRY, normalizeLocation, recognizedCountry, US_STATES, type Location } from "@/lib/places";

/** A formatted US postal address has a state abbreviation before the ZIP. */
export function placeFromAddress(address: string): Location {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  const country = recognizedCountry(parts.at(-1) ?? "");
  if (country !== HOME_COUNTRY) return normalizeLocation({ country });

  const postal = parts.at(-2)?.match(/^([A-Z]{2})\s+\d{5}(?:-\d{4})?$/i);
  const state = postal && US_STATES[postal[1]!.toUpperCase()];
  if (!state) return normalizeLocation({ country });
  return normalizeLocation({ city: parts.at(-3), state, country });
}
