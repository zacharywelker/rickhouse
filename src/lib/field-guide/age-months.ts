// Pure: the age a comparison should use, in months. No DB imports.
export type AgeMonths = { min: number; max: number } | null;
type Facts = {
  ageYears: string | null;
  ageMonths: number | null;
  ageDays: number | null;
  ageStatement: string | null;
};

const NUM = "(\\d+(?:\\.\\d+)?)";
const RANGE = new RegExp(`^${NUM}\\s*(?:-|–|—|to)\\s*${NUM}\\s*(?:years?|yrs?)?(?:\\s+old)?$`, "i");
const POINT = new RegExp(`^${NUM}\\s*(?:years?|yrs?)(?:\\s+old)?$`, "i");
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Whiskey shows its age statement first; other spirits show measured parts first (as the old comparison did).
 * A range statement is a range, "N years" a point; NAS or free text resolves to nothing, falling back to the
 * recorded numbers, else unknown (null).
 */
export function resolveAgeMonths(f: Facts, isWhiskey: boolean): AgeMonths {
  const numeric =
    f.ageYears === null && f.ageMonths === null && f.ageDays === null
      ? null
      : round(Number(f.ageYears ?? 0) * 12 + (f.ageMonths ?? 0) + (f.ageDays ?? 0) / 30);
  const statement = isWhiskey || numeric === null ? f.ageStatement?.trim() : null;
  const range = statement ? RANGE.exec(statement) : null;
  if (range) {
    const [lo, hi] = [Number(range[1]) * 12, Number(range[2]) * 12].sort((a, b) => a - b);
    return { min: round(lo!), max: round(hi!) };
  }
  const point = statement ? POINT.exec(statement) : null;
  if (point) return { min: round(Number(point[1]) * 12), max: round(Number(point[1]) * 12) };
  return numeric === null ? null : { min: numeric, max: numeric };
}
