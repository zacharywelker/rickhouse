// Pure helpers behind the bottle page's Comparison: who is listed, and what each row says. No DB imports.
import {
  compareBottles,
  type CompareBottle,
  type CompareTarget,
  type Comparison,
  type Verdict,
} from "./compare";
import type { ShelfBottle } from "./model";
import { formatMoney } from "@/lib/utils";

export type SelectionPick =
  | { kind: "finish" | "ingredient"; id: number }
  | { kind: "age" | "finish-group" };
export type SelectionState = {
  target: CompareTarget;
  pick: SelectionPick | null;
  exact: boolean;
};

/** A single-component spirit compares on that component; anything else on all of them. */
export function defaultTarget(focus: Pick<CompareBottle, "components">): CompareTarget {
  return focus.components.length === 1
    ? { kind: "component", index: 0 }
    : { kind: "all" };
}
/** Choosing a component clears any other pick. */
export const chooseTarget = (s: SelectionState, target: CompareTarget): SelectionState => ({
  ...s,
  target,
  pick: null,
});
/** Choosing anything else clears the component target back to the default. */
export const choosePick = (
  s: SelectionState,
  pick: SelectionPick | null,
  fallback: CompareTarget,
): SelectionState => ({ ...s, pick, target: fallback });

export const samePick = (a: SelectionPick | null, b: SelectionPick | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    ("id" in a ? "id" in b && a.id === b.id : !("id" in b)));
export const sameTarget = (a: CompareTarget, b: CompareTarget) =>
  a.kind === b.kind && (a.kind === "all" || (b.kind === "component" && a.index === b.index));

export function toCompare(b: ShelfBottle): CompareBottle {
  return {
    id: b.id,
    components: b.components,
    ageMonths: b.ageMonths,
    finishIds: b.finishIds,
    proof: b.proof === null ? null : Number(b.proof),
    pricePaid: b.pricePaid,
    rating: b.average === null ? null : Number(b.average),
  };
}

export type LikeEntry = { bottle: ShelfBottle; result: Comparison };
const alike = (v: Verdict, ...also: Verdict[]) => ["same", "close", "part", ...also].includes(v);

/** The bottles on the shelf that match the selection, best first. The shelf is already the owner's own on-shelf bottles. */
export function likeEntries(
  focus: CompareBottle,
  shelf: ShelfBottle[],
  target: CompareTarget,
  pick: SelectionPick | null,
  exact: boolean,
): LikeEntry[] {
  const out: LikeEntry[] = [];
  for (const bottle of shelf) {
    if (bottle.id === focus.id) continue;
    const result = compareBottles(focus, toCompare(bottle), target, exact);
    const ok = !pick
      ? alike(result.mashbill.verdict) ||
        (result.mashbill.verdict === "unknown" &&
          (result.distillery.verdict === "same" || result.distillery.verdict === "part"))
      : pick.kind === "finish"
        ? bottle.finishIds.includes(pick.id)
        : pick.kind === "ingredient"
          ? bottle.ingredientIds.includes(pick.id)
          : pick.kind === "age"
            ? result.age.verdict === "same" || result.age.verdict === "close"
            : result.finish.verdict === "same" || result.finish.verdict === "part";
    if (ok) out.push({ bottle, result });
  }
  return out.sort(
    (a, b) =>
      b.result.score - a.result.score ||
      Number(b.bottle.average ?? 0) - Number(a.bottle.average ?? 0) ||
      a.bottle.id - b.bottle.id,
  );
}

export function ageText(age: CompareBottle["ageMonths"]): string | null {
  if (!age) return null;
  const one = (m: number) =>
    m % 12 === 0 ? `${m / 12} ${m === 12 ? "year" : "years"}` : `${m} months`;
  return age.min === age.max ? one(age.min) : `${one(age.min)} to ${one(age.max)}`;
}

export type RowItem = { mark: "✓" | "≈" | "≠" | "▲" | "▼"; text: string; /** Spoken in place of the glyph, for a gap whose direction the glyph alone carries. */ sr?: string };
const num = (n: number) => String(Math.round(n * 100) / 100);

/** What is alike and what differs. A fact that is unknown on either side is in neither list. */
export function rowItems(
  focus: CompareBottle,
  other: CompareBottle,
  r: Comparison,
  target: CompareTarget,
  currency?: string,
): { alike: RowItem[]; differs: RowItem[] } {
  const a: RowItem[] = [];
  const d: RowItem[] = [];
  const m = r.mashbill;
  if (m.verdict === "same") a.push({ mark: "✓", text: "Mashbill" });
  else if (m.verdict === "close") a.push({ mark: "≈", text: "Mashbill (close)" });
  else if (m.verdict === "part")
    a.push({
      mark: "≈",
      text:
        target.kind === "all" && m.of > 1 && m.of === focus.components.length
          ? `${m.matched} of ${m.of} components`
          : "Mashbill (partly)",
    });
  else if (m.verdict === "different") d.push({ mark: "≠", text: "Mashbill differs" });

  if (r.distillery.verdict === "same") a.push({ mark: "✓", text: "Distillery" });
  else if (r.distillery.verdict === "part") a.push({ mark: "≈", text: "Distillery (partly)" });
  else if (r.distillery.verdict === "different") d.push({ mark: "≠", text: "Distillery differs" });

  if (r.age.verdict === "same") a.push({ mark: "✓", text: "Age" });
  else if (r.age.verdict === "close") a.push({ mark: "≈", text: "Age (close)" });
  else if (r.age.verdict === "different")
    d.push({ mark: "≠", text: `Age: ${ageText(other.ageMonths) ?? ""}`.trim() });

  const f = r.finish;
  if (f.verdict === "same") a.push({ mark: "✓", text: "Finish" });
  else if (f.verdict === "part")
    a.push({ mark: "≈", text: `Finish ${f.shared.length} of ${new Set(focus.finishIds).size}` });
  else if (f.verdict === "different") d.push({ mark: "≠", text: "Finish differs" });

  if (r.proofDelta !== null) {
    if (Math.abs(r.proofDelta) < 1) a.push({ mark: "✓", text: "Proof" });
    else {
      const n = Math.abs(r.proofDelta);
      d.push({
        mark: r.proofDelta > 0 ? "▲" : "▼",
        text: `${num(n)}° proof · ${num(n / 2)}% ABV`,
        sr: `Proof ${r.proofDelta > 0 ? "higher" : "lower"}`,
      });
    }
  }
  if (r.priceDelta !== null && Math.abs(r.priceDelta) >= 1)
    d.push({
      mark: r.priceDelta > 0 ? "▲" : "▼",
      text: formatMoney(String(Math.round(Math.abs(r.priceDelta) * 100) / 100), currency),
      sr: `Price ${r.priceDelta > 0 ? "higher" : "lower"}`,
    });
  return { alike: a, differs: d };
}

/** The verdict column: blank when unknown. */
export function verdictLabel(v: Verdict | null): { mark: string; text: string; tone: "same" | "close" | "diff" } | null {
  switch (v) {
    case "same":
      return { mark: "✓", text: "Same", tone: "same" };
    case "close":
      return { mark: "≈", text: "Close", tone: "close" };
    case "part":
      return { mark: "≈", text: "Partly", tone: "close" };
    case "different":
      return { mark: "≠", text: "Different", tone: "diff" };
    default:
      return null;
  }
}
