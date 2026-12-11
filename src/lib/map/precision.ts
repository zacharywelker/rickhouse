import { HOME_COUNTRY, normalizeCountry } from "@/lib/places";

export type Precision = "city" | "state" | "country" | "none";

export function placePrecision(
  place: { city: string | null; state: string | null; country: string | null },
  options: { resource: string; online?: boolean },
): Precision {
  if (options.resource === "stores" && options.online) return "none";
  if (place.city?.trim()) return "city";
  if (place.state?.trim()) return "state";
  if (!place.country?.trim()) return "none";
  // Existing distilleries can still carry the old default with no entered place.
  if (options.resource === "distilleries" && normalizeCountry(place.country) === HOME_COUNTRY) return "none";
  return "country";
}
