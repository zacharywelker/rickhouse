import { describe, expect, it } from "vitest";
import { readDbf, readShp } from "../shapefile";

describe("Natural Earth file readers", () => {
  it("reads DBF records in order and strips NUL and space padding", () => {
    const headerLength = 97;
    const recordLength = 17;
    const dbf = Buffer.alloc(headerLength + 2 * recordLength);
    dbf.writeUInt32LE(2, 4);
    dbf.writeUInt16LE(headerLength, 8);
    dbf.writeUInt16LE(recordLength, 10);
    dbf.write("name", 32);
    dbf.write("C", 43);
    dbf[48] = 12;
    dbf.write("postal", 64);
    dbf.write("C", 75);
    dbf[80] = 4;
    dbf[96] = 0x0d;
    dbf.write("  Québec\0", headerLength);
    dbf.write("QC  ", headerLength + 13);
    dbf.write(" Ontario", headerLength + recordLength);
    dbf.write("ON\0 ", headerLength + recordLength + 13);

    expect(readDbf(dbf)).toEqual([
      { name: "Québec", postal: "QC" },
      { name: "Ontario", postal: "ON" },
    ]);
  });

  it("keeps the record and part boundaries of polygon rings", () => {
    const west = [[0, 0], [0, 1], [1, 1], [0, 0]];
    const east = [[4, 0], [4, 1], [5, 1], [4, 0]];
    const island = [[-4, -3], [-4, -2], [-3, -2], [-4, -3]];
    const records = [[west], [east, island]].map((rings, index) => {
      const points = rings.flat();
      const bodyLength = 44 + rings.length * 4 + points.length * 16;
      const record = Buffer.alloc(8 + bodyLength);
      record.writeInt32BE(index + 1, 0);
      record.writeInt32BE(bodyLength / 2, 4);
      record.writeInt32LE(5, 8);
      record.writeInt32LE(rings.length, 44);
      record.writeInt32LE(points.length, 48);
      let partStart = 0;
      for (const [part, ring] of rings.entries()) {
        record.writeInt32LE(partStart, 52 + part * 4);
        partStart += ring.length;
      }
      const pointsOffset = 52 + rings.length * 4;
      for (const [point, coordinates] of points.entries()) {
        record.writeDoubleLE(coordinates[0]!, pointsOffset + point * 16);
        record.writeDoubleLE(coordinates[1]!, pointsOffset + point * 16 + 8);
      }
      return record;
    });
    const header = Buffer.alloc(100);
    header.writeInt32BE(9994, 0);
    header.writeInt32BE((100 + records.reduce((length, record) => length + record.length, 0)) / 2, 24);
    header.writeInt32LE(1000, 28);
    header.writeInt32LE(5, 32);

    expect(readShp(Buffer.concat([header, ...records]))).toEqual([[west], [east, island]]);
  });
});
