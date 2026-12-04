import type { SheetColumn, SheetView } from "./sheet";

/**
 * Which columns are pinned beside Brand and Label, and in what order the rest go: pure rules, no React.
 * The sheet draws what `arrange` returns; the header menu changes the layout through the functions below.
 * A "unit" is a column's `with ?? id`, so the three age boxes (or any linked columns) pin and move together.
 */

export type ViewKey = "both" | "labels" | "bottles";

/** The key a view's layout is saved under: pins and order are remembered per view. */
export function viewKey(view: SheetView): ViewKey {
  if (view.labels && view.bottles) return "both";
  return view.labels ? "labels" : "bottles";
}

/**
 * `order` is the order of every unit the person has seen, including ones not shown right now (hidden, another category,
 * another view), so a unit that comes back returns to its slot. `pinned` is the pinned units, in the order they were pinned.
 */
export type Layout = { order: string[]; pinned: string[] };

export const EMPTY_LAYOUT: Layout = { order: [], pinned: [] };

const strings = (raw: unknown): string[] => (Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string"))] : []);

/** Whatever was in storage, as a layout: anything that is not a list of text is ignored. */
export function parseLayout(raw: unknown): Layout {
  if (typeof raw !== "object" || raw === null) return EMPTY_LAYOUT;
  const { order, pinned } = raw as Record<string, unknown>;
  return { order: strings(order), pinned: strings(pinned) };
}

/** A pinned column with no width of its own is this wide. */
export const PINNED_DEFAULT_WIDTH = 120;

export const unitOf = (column: SheetColumn): string => column.with ?? column.id;

/** A pinned column's width: as dragged, else its own, else the default. */
export function pinnedWidth(column: SheetColumn, dragged: Readonly<Record<string, number>>): number {
  return dragged[column.id] ?? column.width ?? PINNED_DEFAULT_WIDTH;
}

/** The shown columns that are not Brand or Label, grouped by unit in the order the units first appear. */
function unitsOf(columns: ReadonlyArray<SheetColumn>): Map<string, SheetColumn[]> {
  const units = new Map<string, SheetColumn[]>();
  for (const column of columns) {
    if (column.identity) continue;
    const unit = unitOf(column);
    const group = units.get(unit);
    if (group) group.push(column);
    else units.set(unit, [column]);
  }
  return units;
}

/** The remembered order with every shown unit that has no slot yet placed after the unit before it (else first). */
function settled(layout: Layout, units: ReadonlyMap<string, SheetColumn[]>): string[] {
  const order = [...new Set(layout.order)];
  let before: string | null = null;
  for (const unit of units.keys()) {
    if (!order.includes(unit)) order.splice(before === null ? 0 : order.indexOf(before) + 1, 0, unit);
    before = unit;
  }
  return order;
}

/**
 * Put the columns in the order the sheet draws them: Brand and Label, then the pinned units (each taken while the pinned
 * width stays within `budget`, stopping at the first that does not fit), then every other unit in its remembered order.
 * `held` is the ids of the columns in the pinned area.
 */
export function arrange(
  columns: ReadonlyArray<SheetColumn>,
  layout: Layout,
  budget: number,
  widthOf: (column: SheetColumn) => number,
): { columns: SheetColumn[]; held: string[] } {
  const units = unitsOf(columns);
  const heldUnits: string[] = [];
  let used = 0;
  for (const unit of layout.pinned) {
    const group = units.get(unit);
    if (!group) continue;
    used += group.reduce((sum, column) => sum + widthOf(column), 0);
    if (used > budget) break;
    heldUnits.push(unit);
  }
  const held = new Set(heldUnits);
  const rest = settled(layout, units).filter((unit) => units.has(unit) && !held.has(unit));
  const out = columns.filter((column) => column.identity);
  for (const unit of [...heldUnits, ...rest]) out.push(...units.get(unit)!);
  const heldIds = heldUnits.flatMap((unit) => units.get(unit)!.map((column) => column.id));
  return { columns: out, held: heldIds };
}

/** Pin a unit (after the ones already pinned), keeping the slot it has now so unpinning puts it back. */
export function pinUnit(layout: Layout, columns: ReadonlyArray<SheetColumn>, unit: string): Layout {
  if (columns.some((column) => column.identity && column.id === unit)) return layout;
  const order = settled(layout, unitsOf(columns));
  return { order, pinned: layout.pinned.includes(unit) ? layout.pinned : [...layout.pinned, unit] };
}

export const unpinUnit = (layout: Layout, unit: string): Layout => ({ order: layout.order, pinned: layout.pinned.filter((p) => p !== unit) });

export const unpinAll = (layout: Layout): Layout => ({ order: layout.order, pinned: [] });

/** Forget the remembered order; the pins stay. */
export const resetLayout = (layout: Layout): Layout => ({ order: [], pinned: layout.pinned });

/**
 * Swap a unit with its neighbour in the same area, skipping units not shown; never crosses between areas. `held` is the column
 * ids `arrange` held (a pinned unit that did not fit is drawn among the unpinned, so it moves among them); left out, every pinned unit counts as held.
 */
export function moveUnit(layout: Layout, columns: ReadonlyArray<SheetColumn>, unit: string, delta: -1 | 1, held?: ReadonlyArray<string>): Layout {
  const units = unitsOf(columns);
  if (!units.has(unit)) return layout;
  const heldUnits = new Set(columns.filter((c) => (held ? held.includes(c.id) : layout.pinned.includes(unitOf(c)))).map(unitOf));
  const order = settled(layout, units);
  const pinned = heldUnits.has(unit);
  const area = pinned ? layout.pinned : order;
  const shown = area.filter((u) => units.has(u) && heldUnits.has(u) === pinned);
  const other = shown[shown.indexOf(unit) + delta];
  if (other === undefined) return layout;
  const swap = (list: string[]): string[] => {
    const next = [...list];
    const i = next.indexOf(unit);
    const j = next.indexOf(other);
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  };
  return pinned ? { order, pinned: swap(layout.pinned) } : { order: swap(order), pinned: layout.pinned };
}

/**
 * Where a dragged unit lands: `spans` are the on-screen extents of the units of its area in order, `from` its index in them.
 * The slot is the number of the other units whose middle is left of the pointer, so a pointer past either end gives the first
 * or last slot (which is how a drag into the other area snaps to its edge).
 */
export function dropSlot(x: number, spans: ReadonlyArray<{ left: number; right: number }>, from: number): number {
  return spans.filter((span, i) => i !== from && (span.left + span.right) / 2 < x).length;
}

/**
 * Move a unit to index `slot` among the shown units of its area: the held (pinned) units if it is held, else the shown units
 * that are not held (a pinned unit that did not fit is drawn among those, and stays pinned). Units not shown keep their place.
 * Never pins or unpins. Returns the same layout when nothing would change.
 */
export function placeUnit(layout: Layout, columns: ReadonlyArray<SheetColumn>, unit: string, slot: number, held: ReadonlyArray<string>): Layout {
  const units = unitsOf(columns);
  if (!units.has(unit)) return layout;
  const heldUnits = new Set(columns.filter((c) => held.includes(c.id)).map(unitOf));
  const isHeld = heldUnits.has(unit);
  const order = settled(layout, units);
  const list = isHeld ? layout.pinned : order;
  const inArea = (u: string) => units.has(u) && heldUnits.has(u) === isHeld;
  const others = list.filter((u) => u !== unit && inArea(u));
  const at = Math.max(0, Math.min(slot, others.length));
  const rest = list.filter((u) => u !== unit);
  const before = others[at];
  const next = before === undefined ? (others.length === 0 ? list : [...rest.slice(0, rest.indexOf(others[others.length - 1]!) + 1), unit, ...rest.slice(rest.indexOf(others[others.length - 1]!) + 1)]) : [...rest.slice(0, rest.indexOf(before)), unit, ...rest.slice(rest.indexOf(before))];
  if (next.every((u, i) => u === list[i])) return layout;
  return isHeld ? { order: layout.order, pinned: next } : { order: next, pinned: layout.pinned };
}

/** Why a unit cannot be pinned right now, or null when it can. */
export function pinProblem(
  columns: ReadonlyArray<SheetColumn>,
  layout: Layout,
  unit: string,
  budget: number,
  widthOf: (column: SheetColumn) => number,
): string | null {
  if (columns.some((column) => column.identity && column.id === unit)) return "Brand and Label are always pinned";
  if (layout.pinned.includes(unit)) return "Already pinned";
  const { held } = arrange(columns, pinUnit(layout, columns, unit), budget, widthOf);
  const fits = columns.some((column) => unitOf(column) === unit && held.includes(column.id));
  return fits ? null : "Pinned columns can use at most half the sheet";
}
