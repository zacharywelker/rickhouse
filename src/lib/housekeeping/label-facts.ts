/**
 * The facts of a label that a merge may carry over from the removed label.
 * Pure: no database, no network, no React. The server-side merge lives in
 * `@/lib/expressions/merge`, which is server-only, so the list is repeated here.
 */
export const KEEPABLE = [
  "categoryId",
  "proof",
  "ageYears",
  "ageStatement",
  "sizeMl",
  "msrp",
  "upc",
] as const;

export type KeepableFact = (typeof KEEPABLE)[number];

export const FACT_LABELS: Record<KeepableFact, string> = {
  categoryId: "Category",
  proof: "Proof",
  ageYears: "Age (years)",
  ageStatement: "Age statement",
  sizeMl: "Size (ml)",
  msrp: "MSRP",
  upc: "UPC",
};

/** One label's facts: the raw stored value, and how to show it. */
export type FactSide = Record<KeepableFact, { value: unknown; text: string | null }>;

/** A fact where the other label has something the survivor does not agree with. */
export type FactOption = {
  fact: KeepableFact;
  label: string;
  survivor: string | null;
  other: string | null;
  takeByDefault: boolean;
};

/** True for null, undefined and strings that are empty after trimming. Numbers, including 0, are not blank. */
export function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  return false;
}

/** Whether two stored values count as the same, ignoring case and surrounding space. Two blanks are the same. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

/**
 * The facts the other label can give that the survivor cannot take as they are:
 * the other side has a value and it differs from the survivor's. A survivor with
 * a blank value takes the other's by default; a conflict defaults to the survivor.
 */
export function factOptions(survivor: FactSide, other: FactSide): FactOption[] {
  const options: FactOption[] = [];
  for (const fact of KEEPABLE) {
    const s = survivor[fact];
    const o = other[fact];
    if (isBlank(o.value)) continue;
    if (sameValue(s.value, o.value)) continue;
    options.push({
      fact,
      label: FACT_LABELS[fact],
      survivor: s.text,
      other: o.text,
      takeByDefault: isBlank(s.value),
    });
  }
  return options;
}

/**
 * The facts a request asks to keep, limited to those on offer. Anything that is
 * not an array, not a string, or not offered is dropped; duplicates collapse, and
 * the result follows KEEPABLE order.
 */
export function sanitizeKeep(keep: unknown, offered: readonly KeepableFact[]): KeepableFact[] {
  if (!Array.isArray(keep)) return [];
  return KEEPABLE.filter((fact) => offered.includes(fact) && keep.includes(fact));
}

/** How many of a label's facts have a non-blank value. */
export function filledCount(side: FactSide): number {
  return KEEPABLE.filter((fact) => !isBlank(side[fact].value)).length;
}

/**
 * The id of the label a merge keeps: more bottles wins, then more filled facts,
 * then the lower id.
 */
export function chooseSurvivor(
  a: { id: number; bottles: number; filled: number },
  b: { id: number; bottles: number; filled: number },
): number {
  if (a.bottles !== b.bottles) return a.bottles > b.bottles ? a.id : b.id;
  if (a.filled !== b.filled) return a.filled > b.filled ? a.id : b.id;
  return Math.min(a.id, b.id);
}

/** How a stored fact reads on the card: "100.00" proof as "100", the price with its dollar sign, the size in ml. */
export function factText(fact: KeepableFact, value: unknown, categoryName?: string | null): string | null {
  if (isBlank(value)) return null;
  if (fact === "categoryId") return categoryName ?? null;
  const number = Number(value);
  switch (fact) {
    case "proof":
    case "ageYears":
      return Number.isFinite(number) ? String(number) : String(value).trim();
    case "msrp":
      return Number.isFinite(number) ? `$${number.toFixed(2)}` : String(value).trim();
    case "sizeMl":
      return `${String(value).trim()} ml`;
    default:
      return String(value).trim();
  }
}

/** The age as a person reads it: "8 years 6 months". Null when there are no years, months or days. */
export function ageText(years: unknown, months: unknown, days: unknown): string | null {
  const parts: string[] = [];
  const y = isBlank(years) ? NaN : Number(years);
  if (Number.isFinite(y)) parts.push(`${y} ${y === 1 ? "year" : "years"}`);
  for (const [value, unit] of [[months, "month"], [days, "day"]] as const) {
    const n = isBlank(value) ? NaN : Number(value);
    if (Number.isFinite(n)) parts.push(`${n} ${n === 1 ? unit : `${unit}s`}`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * A label's keepable facts as the picker compares them, from its row and its category's name. The age is the whole
 * tuple (years, months, days): two labels of 8 years differ if one is 8 years 6 months, and an age given only in months
 * still counts as an age.
 */
export function factSideOf(
  row: Partial<Record<KeepableFact | "ageMonths" | "ageDays", unknown>>,
  categoryName?: string | null,
): FactSide {
  const side = Object.fromEntries(KEEPABLE.map((fact) => [fact, { value: row[fact] ?? null, text: factText(fact, row[fact], categoryName) }])) as FactSide;
  const age = ageText(row.ageYears, row.ageMonths, row.ageDays);
  side.ageYears = { value: age, text: age };
  return side;
}
