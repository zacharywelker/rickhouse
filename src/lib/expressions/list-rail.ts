import type { LabelListState, RailItem } from "./list-types";

/** The letter a name files under: A–Z with accents and leading quotes ignored, "#" for digits and anything else. */
export function railBucket(name: string): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").replace(/^[^\p{L}\p{N}]+/u, "");
  const letter = plain.charAt(0).toUpperCase();
  return /^[A-Z]$/.test(letter) ? letter : "#";
}

const pageOf = (before: number, pageSize: number) => Math.floor(before / pageSize) + 1;

/** One rail item per letter that has a row; "#" leads when ascending and trails when descending. `before` counts the rows ahead of the letter's first row in the current order. */
export function buildLetterRail(
  counts: ReadonlyArray<{ bucket: string; firstRowId: number; firstGroupKey: string | null; before: number }>,
  pageSize: number,
  desc: boolean,
): RailItem[] {
  const rank = (bucket: string) => (bucket === "#" ? 0 : bucket.charCodeAt(0) - 64);
  return [...counts]
    .sort((a, b) => (desc ? rank(b.bucket) - rank(a.bucket) : rank(a.bucket) - rank(b.bucket)))
    .map((c) => ({ label: c.bucket, page: pageOf(c.before, pageSize), rowId: c.firstRowId, groupKey: c.firstGroupKey }));
}

export const MSRP_TICKS: readonly number[] = [10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500];

/**
 * Value ticks: proof in steps of 10 across the data, MSRP on a fixed ladder. A tick means "the list reaches this value here";
 * `offsets` finds the first row at that value in the current order, or null, and a tick with no row is dropped.
 */
export function buildValueRail(
  kind: "proof" | "msrp",
  min: number,
  max: number,
  offsets: (tick: number) => { before: number; rowId: number } | null,
  pageSize: number,
  desc: boolean,
): RailItem[] {
  let ticks: number[];
  if (kind === "msrp") ticks = MSRP_TICKS.filter((t) => t >= min && t <= max);
  else {
    ticks = [];
    for (let t = Math.floor(min / 10) * 10; t <= Math.ceil(max / 10) * 10; t += 10) ticks.push(t);
  }
  if (desc) ticks.reverse();
  const items: RailItem[] = [];
  for (const tick of ticks) {
    const hit = offsets(tick);
    if (hit) items.push({ label: kind === "msrp" ? `$${tick}` : String(tick), page: pageOf(hit.before, pageSize), rowId: hit.rowId, groupKey: null });
  }
  return items;
}

/** What the rail jumps by, or null where no rail makes sense (Details, Category, Own, Category grouping). */
export function railCaption(state: LabelListState): string | null {
  if (state.group === "category") return null;
  if (state.group === "brand") return "Brand";
  switch (state.sort) {
    case "brand": return "Brand";
    case "name": return "Label";
    case "proof": return "Proof";
    case "msrp": return "MSRP";
    default: return null;
  }
}
