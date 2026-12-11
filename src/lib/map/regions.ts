import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { HOME_COUNTRY, normalizeCountry } from "@/lib/places";
import type { RegionFile } from "../../../scripts/regions/assemble";

type Country = RegionFile["countries"][number];
type Region = Country["regions"][number];
type Nation = NonNullable<Region["nation"]>;
type Place = { state: string | null; country: string | null };

export type RegionHit = { key: string; label: string; polygons: number[][][] };
export type Match =
  | { ok: true; hit: RegionHit }
  | { ok: false; reason: "unknown-country" | "unknown-state" | "ambiguous"; detail: string };

type Scope = {
  key: string;
  label: string;
  regions: Region[];
  states: Map<string, { region: Region; rank: number; regionKey: string }>;
  wholeHit?: RegionHit;
};

export type RegionData = {
  countriesByName: Map<string, Scope>;
  countriesByCode: Map<string, Scope>;
  nationsByName: Map<string, Scope>;
  countriesByState: Map<string, Scope[]>;
};

const UK_CODE = "GBR";
const nations: readonly Nation[] = ["England", "Scotland", "Wales", "Northern Ireland"];
const countryAliasCodes = new Map([
  ["usa", HOME_COUNTRY],
  ["czech republic", "CZE"],
]);

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replaceAll(".", "")
    .trim().replace(/\s+/g, " ").toLowerCase();
}

function indexScope(key: string, label: string, regions: Region[], keys: Map<Region, string>): Scope {
  const states: Scope["states"] = new Map();
  for (const region of regions) {
    const regionKey = keys.get(region)!;
    const shortCode = region.code.includes("-") ? region.code.slice(region.code.indexOf("-") + 1) : "";
    const spellings = [region.code, shortCode, region.postal, region.name, region.nameEn, ...region.alt];
    for (const [index, spelling] of spellings.entries()) {
      const state = fold(spelling);
      // All alternate names have the same priority. Keep the first row on ties.
      const rank = Math.min(index, 5);
      const previous = states.get(state);
      if (state && (!previous || rank < previous.rank)) states.set(state, { region, rank, regionKey });
    }
  }
  return { key, label, regions, states };
}

export function parseRegionData(buffer: Buffer): RegionData {
  const file: RegionFile = JSON.parse(gunzipSync(buffer).toString("utf8"));
  if (file.version !== 1) throw new Error("Unsupported region data version");

  const countriesByName: RegionData["countriesByName"] = new Map();
  const countriesByCode: RegionData["countriesByCode"] = new Map();
  const nationsByName: RegionData["nationsByName"] = new Map();
  const countriesByState: RegionData["countriesByState"] = new Map();

  const regionKeys = new Map<Region, string>();
  const codeOccurrences = new Map<string, number>();
  for (const country of file.countries) {
    for (const region of country.regions) {
      // Natural Earth reuses some ISO codes for different subdivisions, such as IE-D for Fingal and Dublin.
      const occurrence = (codeOccurrences.get(region.code) ?? 0) + 1;
      codeOccurrences.set(region.code, occurrence);
      regionKeys.set(region, occurrence === 1 ? `region:${region.code}` : `region:${region.code}:${occurrence}`);
    }
    const scope = indexScope(`country:${country.code}`, country.name, country.regions, regionKeys);
    countriesByName.set(fold(country.name), scope);
    countriesByCode.set(country.code, scope);
    for (const state of scope.states.keys()) {
      const candidates = countriesByState.get(state);
      if (candidates) candidates.push(scope);
      else countriesByState.set(state, [scope]);
    }
  }

  const uk = countriesByCode.get(UK_CODE);
  if (uk) {
    for (const nation of nations) {
      const councils = uk.regions.filter((region) => region.nation === nation);
      if (councils.length === 0) continue;
      const name = fold(nation);
      nationsByName.set(name, indexScope(`nation:${nation}`, nation, councils, regionKeys));
      const candidates = countriesByState.get(name) ?? [];
      if (!candidates.includes(uk)) countriesByState.set(name, [...candidates, uk]);
    }
  }

  return { countriesByName, countriesByCode, nationsByName, countriesByState };
}

let cachedData: RegionData | undefined;

export function getRegionData(): RegionData {
  return cachedData ??= parseRegionData(readFileSync(join(process.cwd(), "geodata/regions/admin1.json.gz")));
}

function wholeScope(scope: Scope): Match {
  scope.wholeHit ??= {
    key: scope.key,
    label: scope.label,
    polygons: scope.regions.flatMap((region) => region.polygons),
  };
  return { ok: true, hit: scope.wholeHit };
}

function matchState(scope: Scope, state: string, data: RegionData): Match {
  const name = fold(state);
  const nation = scope === data.countriesByCode.get(UK_CODE) ? data.nationsByName.get(name) : undefined;
  if (nation) return wholeScope(nation);

  const indexed = scope.states.get(name);
  if (!indexed) return { ok: false, reason: "unknown-state", detail: state };
  const { region, regionKey } = indexed;
  return {
    ok: true,
    hit: { key: regionKey, label: region.nameEn || region.name, polygons: region.polygons },
  };
}

export function matchPlace(place: Place, data: RegionData): Match {
  const country = place.country?.trim();
  const state = place.state?.trim() ?? "";

  if (country) {
    const countryName = fold(normalizeCountry(country));
    const aliasCode = countryAliasCodes.get(countryName);
    const aliased = aliasCode ? data.countriesByCode.get(aliasCode) : undefined;
    const scope = data.nationsByName.get(countryName) ?? aliased ?? data.countriesByName.get(countryName);
    if (!scope) return { ok: false, reason: "unknown-country", detail: country };
    if (!state) return wholeScope(scope);

    return matchState(scope, state, data);
  }

  const candidates = data.countriesByState.get(fold(state)) ?? [];
  const home = data.countriesByCode.get(HOME_COUNTRY);
  const scope = candidates.length === 1 ? candidates[0] : candidates.find((candidate) => candidate === home);
  if (scope) return matchState(scope, state, data);
  if (candidates.length === 0) return { ok: false, reason: "unknown-state", detail: state };

  const names = candidates.map((candidate) => candidate.label).sort();
  const countries = new Intl.ListFormat("en", { type: "disjunction" }).format(names);
  return { ok: false, reason: "ambiguous", detail: `could be ${countries}: add the country` };
}
