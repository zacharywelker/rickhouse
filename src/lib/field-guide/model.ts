import {
  whiskeyAge,
  type WhiskeyAgeFacts,
} from "@/lib/expressions/whiskey-age";
import type { CategoryKind } from "@/lib/expressions/rules";
import type { FieldGroup } from "@/db/schema";
import { describeAgeParts } from "@/lib/expressions/display";
import { flavorWord } from "@/lib/journal/flavors";
import type { CompareComponent } from "./compare";

export type OpinionBottle = {
  id: number;
  releaseId: number | null;
  isSingleBarrel: boolean;
  isSingleBarrelPick: boolean;
};
export function opinionScope(
  bottle?: OpinionBottle,
  alwaysSingleBarrel = false,
): "bottle" | "vintage" | "label" {
  if (!bottle) return "label";
  if (alwaysSingleBarrel || bottle.isSingleBarrel || bottle.isSingleBarrelPick)
    return "bottle";
  return bottle.releaseId !== null ? "vintage" : "label";
}

export type OpinionNote = {
  id: number;
  bottleId: number | null;
  tastedOn: string;
  rating: string | null;
  tags: string[];
  overall: string | null;
  nose: string | null;
  palate: string | null;
  finish: string | null;
};
export function summarizeOpinion(notes: OpinionNote[]) {
  const rated = notes.filter(
    (n) => n.rating !== null && Number.isFinite(Number(n.rating)),
  );
  const counts = new Map<string, number>();
  for (const note of notes)
    for (const word of new Set(
      note.tags.map((tag) => flavorWord(tag).trim().toLocaleLowerCase()),
    ))
      counts.set(word, (counts.get(word) ?? 0) + 1);
  return {
    average: rated.length
      ? rated.reduce((sum, note) => sum + Number(note.rating), 0) / rated.length
      : null,
    rated: rated.length,
    flavors: [...counts]
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word)),
  };
}

export type ShelfBottle = {
  isBottledInBond?: boolean;
  age?: AgeComparison | null;
  id: number;
  expressionId: number;
  brand: string;
  name: string;
  barrelNumber: string | null;
  proof: string | null;
  average: string | null;
  status: string;
  fillPct: number;
  distilleryIds: number[];
  mashbillIds: number[];
  ingredientIds: number[];
  places: string[];
  inferredDistilleryIds?: number[];
  components: CompareComponent[];
  finishIds: number[];
  ageMonths: { min: number; max: number } | null;
  pricePaid: number | null;
};
export type ConnectionFact =
  | { kind: "distillery" | "mashbill" | "ingredient"; id: number }
  | { kind: "place"; place: string }
  | { kind: "proof"; proof: string }
  | { kind: "bond" }
  | { kind: "age"; key: string };
export function shelfMatches(
  candidates: ShelfBottle[],
  fact: ConnectionFact,
  excludeBottleId?: number,
): ShelfBottle[] {
  return candidates.filter((b) => {
    if (
      b.id === excludeBottleId ||
      !["owned", "open"].includes(b.status) ||
      b.fillPct <= 0
    )
      return false;
    if (fact.kind === "place")
      return fact.place.trim() !== "" && b.places.includes(fact.place);
    if (fact.kind === "proof")
      return b.proof !== null && Number(b.proof) === Number(fact.proof);
    if (fact.kind === "age") return b.age?.key === fact.key;
    if (fact.kind === "bond") return b.isBottledInBond === true;
    return (
      fact.kind === "distillery"
        ? b.distilleryIds
        : fact.kind === "mashbill"
          ? b.mashbillIds
          : b.ingredientIds
    ).includes(fact.id);
  });
}
export function placeKey(place: {
  state?: string | null;
  country?: string | null;
}): string {
  return [place.state, place.country]
    .map((s) => s?.trim().toLocaleLowerCase())
    .filter(Boolean)
    .join("|");
}

/** A recipe not stated outright on the label: secret, generic or only partly disclosed. */
export function isInferredRecipe(m: { isSecret?: boolean; isGeneric?: boolean; isPartial?: boolean }): boolean {
  return Boolean(m.isSecret || m.isGeneric || m.isPartial);
}

/** Highlight equal disclosed recipes across components; an inferred or partial recipe only matches its own record. */
export function mashbillHoverKey(m: {
  id: number;
  isSecret?: boolean;
  isGeneric?: boolean;
  isPartial?: boolean;
  grains?: Array<{ grain: string; percent: string }>;
}): string {
  if (m.isSecret || m.isGeneric || m.isPartial || !m.grains?.length)
    return `record:${m.id}`;
  return m.grains
    .map((g) => `${g.grain.trim().toLocaleLowerCase()}:${Number(g.percent)}`)
    .sort()
    .join("|");
}

export type AgeComparison = { key: string; reason: string };

/** Compare recorded ages or matching minimums; never equate a range or a legal minimum with an exact age. */
export function comparisonAge(
  facts: WhiskeyAgeFacts,
  kind: CategoryKind,
  group: FieldGroup,
): AgeComparison | null {
  if (group === "gin" && facts.isNas) return null;
  const hasNumeric =
    facts.ageYears !== null ||
    facts.ageMonths !== null ||
    facts.ageDays !== null;
  // Whiskey displays the statement first; other spirits display measured parts first.
  const statement =
    group === "whiskey" || !hasNumeric ? facts.ageStatement?.trim() : null;
  const exactStatement =
    statement &&
    /^(\d+(?:\.\d+)?)\s*(?:years?|yrs?)(?:\s+old)?$/i.exec(statement);
  if (statement && !/^NAS$/i.test(statement) && !exactStatement) {
    return {
      key: `statement:${statement.toLocaleLowerCase().replace(/\s+/g, " ")}`,
      reason: `Same age statement · ${statement}`,
    };
  }
  if (hasNumeric || exactStatement) {
    // An explicit statement is the age displayed on the page, even if an entered number differs.
    const years = exactStatement
      ? Number(exactStatement[1])
      : Number(facts.ageYears ?? 0);
    const months = exactStatement ? 0 : (facts.ageMonths ?? 0);
    const days = exactStatement ? 0 : (facts.ageDays ?? 0);
    const totalMonths = Math.round((years * 12 + months) * 1e6) / 1e6;
    if (![totalMonths, days].every(Number.isFinite)) return null;
    const label = exactStatement
      ? statement
      : describeAgeParts(facts.ageYears, facts.ageMonths, facts.ageDays);
    if (!label) return null;
    return {
      key: `recorded:${totalMonths}:${days}`,
      reason: `Same recorded age · ${label}`,
    };
  }
  const inferred = group === "whiskey" ? whiskeyAge(facts, kind) : null;
  return inferred?.inferred
    ? {
        key: `minimum:${inferred.groupingYears}`,
        reason: `Same inferred minimum · ${inferred.text}`,
      }
    : null;
}
