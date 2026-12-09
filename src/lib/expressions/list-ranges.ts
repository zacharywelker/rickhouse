/**
 * Proof, MSRP and age when a label's vintages differ (spec 5.7). A vintage with a blank value inherits the label's
 * (`expressionReleases` in src/db/schema.ts), so a range is taken over what each vintage actually is.
 */
export type NumRange = { min: number | null; max: number | null };

export function mergeRange(label: number | null, vintages: ReadonlyArray<number | null>): NumRange {
  const values = (vintages.length > 0 ? vintages.map((v) => v ?? label) : [label]).filter((v): v is number => v !== null);
  if (values.length === 0) return { min: null, max: null };
  return { min: Math.min(...values), max: Math.max(...values) };
}

function formatRange(r: NumRange, format: (n: number) => string): string | null {
  if (r.min === null || r.max === null) return null;
  return r.min === r.max ? format(r.min) : `${format(r.min)}–${format(r.max)}`;
}

/** One decimal throughout when any member has one ("121.4–129.0"); whole numbers stay whole. */
export function formatProofRange(r: NumRange): string | null {
  const decimal = [r.min, r.max].some((n) => n !== null && !Number.isInteger(n));
  return formatRange(r, (n) => (decimal ? n.toFixed(1) : String(n)));
}

/** `format` is the account's money formatter (currency symbol and decimals), supplied by the caller. */
export function formatMsrpRange(r: NumRange, format: (n: number) => string): string | null {
  return formatRange(r, format);
}

/** The top of the range when descending and the bottom when ascending, so "strongest first" puts a wide range near the top. */
export function rangeSortValue(r: NumRange, desc: boolean): number | null {
  return desc ? r.max : r.min;
}

export type AgeFact = { years: number | null; isNas: boolean };

/** "12 yr", "6–7 yr", "NAS", or "NAS–8 yr" when vintages mix NAS and aged ones; null when there is no age. */
export function formatAgeRange(label: AgeFact, vintages: ReadonlyArray<AgeFact | null>): string | null {
  const values = vintages.length > 0 ? vintages.map((v) => v ?? label) : [label];
  const years = values.map((v) => v.years).filter((y): y is number => y !== null);
  const hasNas = values.some((v) => v.years === null && v.isNas);
  if (years.length === 0) return hasNas ? "NAS" : null;
  const lo = Math.min(...years);
  const hi = Math.max(...years);
  if (hasNas) return `NAS–${hi} yr`;
  return lo === hi ? `${lo} yr` : `${lo}–${hi} yr`;
}
