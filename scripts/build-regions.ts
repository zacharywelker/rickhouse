import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { buildRegionFile } from "./regions/assemble";
import { readDbf, readShp } from "./regions/shapefile";

const tolerance = 0.03;
const maxGzipBytes = 2 * 1024 * 1024;

function main(directory: string | undefined) {
  if (!directory) throw new Error("Usage: npm run regions:build -- <unzipped Natural Earth directory>");

  const source = join(directory, "ne_10m_admin_1_states_provinces");
  const rows = readDbf(readFileSync(`${source}.dbf`));
  const shapes = readShp(readFileSync(`${source}.shp`));
  const data = buildRegionFile(rows, shapes, tolerance);
  const compressed = gzipSync(JSON.stringify(data), { level: 9 });
  if (compressed.length >= maxGzipBytes) {
    throw new Error(`Region data is ${compressed.length} bytes gzipped. It must be under ${maxGzipBytes} bytes.`);
  }

  const output = "geodata/regions/admin1.json.gz";
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, compressed);

  const pointCount = data.countries.flatMap((country) => country.regions)
    .flatMap((region) => region.polygons).reduce((count, ring) => count + ring.length, 0);
  console.log(`Wrote ${output}: ${rows.length} records, ${pointCount} points, ${compressed.length} bytes gzipped`);
}

main(process.argv[2]);
