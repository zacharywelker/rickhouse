import type { AdminRow, ColumnSpec } from "./types";

export function filterAdminRows(rows: AdminRow[], columns: ColumnSpec[], query: string): AdminRow[] {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return rows;

  return rows.filter((row) => columns.some((column) => {
    const cell = row.cells[column.key];
    return typeof cell === "string" && cell.toLocaleLowerCase().includes(search);
  }));
}
