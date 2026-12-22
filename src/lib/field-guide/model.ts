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
  id: number;
  brand: string;
  name: string;
  barrelNumber: string | null;
  proof: string | null;
  average: string | null;
  status: string;
  fillPct: number;
  ingredientIds: number[];
  components: CompareComponent[];
  finishIds: number[];
  ageMonths: { min: number; max: number } | null;
  pricePaid: number | null;
};
export type ConnectionFact = { kind: "proof"; proof: string } | { kind: "bond" };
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
    return fact.kind === "proof"
      ? b.proof !== null && Number(b.proof) === Number(fact.proof)
      : b.isBottledInBond === true;
  });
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
