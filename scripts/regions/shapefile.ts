function dbfText(buffer: Buffer, start: number, length: number): string {
  return buffer.toString("utf8", start, start + length).replaceAll("\0", "").trim();
}

export function readDbf(buffer: Buffer): Array<Record<string, string>> {
  const recordCount = buffer.readUInt32LE(4);
  const headerLength = buffer.readUInt16LE(8);
  const recordLength = buffer.readUInt16LE(10);
  if (headerLength < 33 || recordLength < 1 || headerLength + recordCount * recordLength > buffer.length) {
    throw new Error("Invalid DBF record layout");
  }

  const fields: Array<{ name: string; offset: number; length: number }> = [];
  let descriptor = 32;
  let fieldOffset = 1; // The first byte is the deletion flag.
  while (descriptor < headerLength && buffer[descriptor] !== 0x0d) {
    if (descriptor + 32 >= headerLength) throw new Error("Incomplete DBF field descriptor");
    const length = buffer.readUInt8(descriptor + 16);
    fields.push({ name: dbfText(buffer, descriptor, 11), offset: fieldOffset, length });
    fieldOffset += length;
    descriptor += 32;
  }
  if (buffer[descriptor] !== 0x0d || fieldOffset > recordLength) {
    throw new Error("Invalid DBF field layout");
  }

  // Keep file order so each row stays paired with its shapefile record.
  return Array.from({ length: recordCount }, (_, index) => {
    const start = headerLength + index * recordLength;
    return Object.fromEntries(fields.map(({ name, offset, length }) => [
      name, dbfText(buffer, start + offset, length),
    ]));
  });
}

function readPolygon(record: Buffer): number[][][] {
  const type = record.readInt32LE(0);
  if (type === 0) return [];
  if (type !== 5) throw new Error(`Expected a polygon SHP record, got type ${type}`);

  const partCount = record.readInt32LE(36);
  const pointCount = record.readInt32LE(40);
  const pointsOffset = 44 + 4 * partCount;
  if (partCount < 1 || pointCount < 4 || pointsOffset + 16 * pointCount !== record.length) {
    throw new Error("Invalid SHP polygon layout");
  }

  const rings: number[][][] = [];
  let start = 0;
  for (let part = 0; part < partCount; part++) {
    const partStart = record.readInt32LE(44 + 4 * part);
    const end = part + 1 === partCount ? pointCount : record.readInt32LE(48 + 4 * part);
    if (partStart !== start || end < start + 4 || end > pointCount) {
      throw new Error("Invalid SHP ring offsets");
    }
    const ring: number[][] = [];
    for (let point = start; point < end; point++) {
      const offset = pointsOffset + 16 * point;
      ring.push([record.readDoubleLE(offset), record.readDoubleLE(offset + 8)]);
    }
    rings.push(ring);
    start = end;
  }
  return rings;
}

export function readShp(buffer: Buffer): number[][][][] {
  if (buffer.length < 100 || buffer.readInt32BE(0) !== 9994 || buffer.readInt32LE(32) !== 5) {
    throw new Error("Expected a polygon shapefile");
  }

  const shapes: number[][][][] = [];
  for (let offset = 100; offset < buffer.length;) {
    const byteLength = buffer.readInt32BE(offset + 4) * 2;
    const start = offset + 8;
    const end = start + byteLength;
    if (byteLength < 4 || end > buffer.length) throw new Error("Incomplete SHP record");
    shapes.push(readPolygon(buffer.subarray(start, end)));
    offset = end;
  }
  return shapes;
}
