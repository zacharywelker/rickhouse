import { isOuterRing, signedRingArea, simplifyRing } from "./simplify";

type Nation = "England" | "Scotland" | "Wales" | "Northern Ireland";

type Region = {
  code: string;
  name: string;
  nameEn: string;
  alt: string[];
  postal: string;
  nation: Nation | null;
  polygons: number[][][];
};

type Country = { code: string; name: string; regions: Region[] };
export type RegionFile = { version: 1; countries: Country[] };

function getNation(country: string, geonunit: string | undefined): Nation | null {
  if (country !== "GBR") return null;
  switch (geonunit) {
    case "England":
    case "Scotland":
    case "Wales":
    case "Northern Ireland":
      return geonunit;
    default:
      return null;
  }
}

function roundRing(ring: number[][], scale = 100): number[][] {
  const rounded: number[][] = [];
  for (const point of ring) {
    const lng = Math.round(point[0]! * scale) / scale;
    const lat = Math.round(point[1]! * scale) / scale;
    const previous = rounded.at(-1);
    if (previous?.[0] !== lng || previous[1] !== lat) rounded.push([lng, lat]);
  }
  return rounded;
}

function regionPolygons(shape: number[][][], tolerance: number): number[][][] {
  const shells = shape.filter(isOuterRing).map((ring) => ({ ring, area: -signedRingArea(ring) }));
  const largest = shells.reduce<(typeof shells)[number] | undefined>(
    (best, shell) => !best || shell.area > best.area ? shell : best,
    undefined,
  );
  const polygons: number[][][] = [];

  for (const shell of shells) {
    if (shell !== largest && shell.area < tolerance ** 2) continue;
    const simplified = roundRing(simplifyRing(shell.ring, tolerance));
    const polygon = isOuterRing(simplified) ? simplified : roundRing(shell.ring);
    if (isOuterRing(polygon)) {
      polygons.push(polygon);
    } else if (shell === largest) {
      // Two decimals can erase very small regions, including Vatican City.
      const finerRing = roundRing(shell.ring, 1000);
      polygons.push(isOuterRing(finerRing) ? finerRing : shell.ring);
    }
  }
  return polygons;
}

export function buildRegionFile(
  rows: Array<Record<string, string>>,
  shapes: number[][][][],
  tolerance: number,
): RegionFile {
  if (rows.length !== shapes.length) {
    throw new Error(`DBF has ${rows.length} records but SHP has ${shapes.length}`);
  }

  const countries = new Map<string, Country>();
  for (const [index, row] of rows.entries()) {
    const countryCode = row.adm0_a3;
    if (!countryCode || !row.admin || !row.iso_3166_2) {
      throw new Error(`Missing country or region identifier in DBF record ${index + 1}`);
    }
    let country = countries.get(countryCode);
    if (!country) {
      country = { code: countryCode, name: row.admin, regions: [] };
      countries.set(countryCode, country);
    }
    country.regions.push({
      code: row.iso_3166_2,
      name: row.name ?? "",
      nameEn: row.name_en ?? "",
      alt: (row.name_alt ?? "").split("|").map((name) => name.trim()).filter(Boolean),
      postal: row.postal ?? "",
      nation: getNation(countryCode, row.geonunit),
      polygons: regionPolygons(shapes[index]!, tolerance),
    });
  }
  return { version: 1, countries: [...countries.values()] };
}
