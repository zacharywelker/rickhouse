import { describe, expect, it } from "vitest";
import { filterAdminRows } from "../search";
import type { AdminRow, CellValue, ColumnSpec } from "../types";

const row = (id: number, cells: Record<string, CellValue>): AdminRow => ({ id, cells, values: {} });
const columns: ColumnSpec[] = [
  { key: "name", label: "Name" },
  { key: "notes", label: "Notes" },
  { key: "count", label: "Count", numeric: true },
  { key: "active", label: "Active" },
  { key: "missing", label: "Missing" },
];
const rows = [
  row(1, { name: "MGP", notes: "Indiana rye", count: 12, active: true }),
  row(2, { name: "Local Shop", notes: "Stocks mgp whiskey", count: 0, active: false }),
  row(3, { name: "Cooperage", notes: null, hidden: "mgp", count: 3, active: true }),
];

describe("filterAdminRows", () => {
  it.each(["", " ", "\t\n "])("returns the same array for a blank query %j", (query) => {
    expect(filterAdminRows(rows, columns, query)).toBe(rows);
  });

  it("matches trimmed case-insensitive substrings across string cells", () => {
    expect(filterAdminRows(rows, columns, " mGp ")).toEqual([rows[0], rows[1]]);
    expect(filterAdminRows(rows, columns, "DIANA R")).toEqual([rows[0]]);
  });

  it("ignores cells outside the listed columns and edit-form values", () => {
    const hidden = { ...row(3, { name: "Cooperage", hidden: "mgp" }), values: { name: "mgp" } };
    expect(filterAdminRows([hidden], columns, "mgp")).toEqual([]);
    expect(filterAdminRows(rows, [], "mgp")).toEqual([]);
  });

  it.each(["12", "true", "false", "null", "undefined"])("ignores non-string cells for %s", (query) => {
    expect(filterAdminRows(rows, columns, query)).toEqual([]);
  });

  it.each(["(", "[", "%", "\\"])("treats %j as literal text without throwing", (query) => {
    expect(filterAdminRows(rows, columns, query)).toEqual([]);
    const literal = row(4, { name: `Text ${query} here` });
    expect(filterAdminRows([literal], columns, query)).toEqual([literal]);
  });

  it("preserves matching row identity and the original order", () => {
    const result = filterAdminRows(rows, columns, "mgp");
    expect(result[0]).toBe(rows[0]);
    expect(result[1]).toBe(rows[1]);
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3]);
  });
});
