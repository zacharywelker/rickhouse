import { flavorWord } from "@/lib/journal/flavors";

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
};
export type ConnectionFact =
  | { kind: "distillery" | "mashbill" | "ingredient"; id: number }
  | { kind: "place"; place: string }
  | { kind: "proof"; proof: string }
  | { kind: "bond" };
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
