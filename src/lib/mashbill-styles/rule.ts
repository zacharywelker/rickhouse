import { grainFamily } from "../tournaments/grains";
import { UNKNOWN, type Assignment } from "./catalog";

export type GrainShare = { grain: string; percent: string | number };

const roundShare = (share: number): number => Math.round(share * 100) / 100;

function classifyKnownGrains(grains: readonly { grain: string; percent: number }[]): Assignment {
  const shares = new Map<string, number>();
  let maltedBarley = 0;
  let unmaltedBarley = 0;

  for (const { grain, percent } of grains) {
    const family = grainFamily(grain);
    if (family === "malt") {
      if (/\bmalt(ed)?\b/i.test(grain) && !/\bun[- ]?malt/i.test(grain)) maltedBarley += percent;
      else unmaltedBarley += percent;
    } else {
      shares.set(family, (shares.get(family) ?? 0) + percent);
    }
  }

  const barley = roundShare(maltedBarley + unmaltedBarley);
  maltedBarley = roundShare(maltedBarley);
  unmaltedBarley = roundShare(unmaltedBarley);
  const corn = roundShare(shares.get("corn") ?? 0);
  const rye = roundShare(shares.get("rye") ?? 0);
  const wheat = roundShare(shares.get("wheat") ?? 0);
  const largestUncommonShare = Math.max(0, ...[...shares]
    .filter(([family]) => family !== "corn" && family !== "rye" && family !== "wheat")
    .map(([, share]) => roundShare(share)));

  if (maltedBarley >= 99) return { family: "malt-100", style: null };
  if (maltedBarley >= 30 && unmaltedBarley >= 30) return { family: "pot-still", style: null };
  if (maltedBarley >= 51) return { family: "malt-whiskey", style: null };
  if (rye >= 51) {
    const style = rye >= 80 ? "high-rye-whiskey" : rye >= 60 ? "standard-rye" : "barely-legal-rye";
    return { family: "rye-whiskey", style };
  }
  if (wheat >= 51) return { family: "wheat-whiskey", style: null };
  if (unmaltedBarley >= 51 || largestUncommonShare >= 51) return { family: "other-grain-whiskey", style: null };
  if (corn < 51) return { family: "other", style: null };
  if (largestUncommonShare >= 10) return { family: "uncommon-grain-bourbon", style: null };
  if (rye >= 10 && wheat >= 10) return { family: "four-grain-bourbon", style: null };
  if (rye === 0 && wheat === 0) return { family: "corn", style: null };

  if (wheat > rye) {
    const style = wheat >= 28 ? "high-wheat" : roundShare(wheat - barley) >= 5 ? "medium-wheat" : "traditional-wheat";
    return { family: "wheated-bourbon", style };
  }
  const style = rye >= 28 ? "high-rye" : roundShare(rye - barley) >= 5 ? "medium-rye" : "traditional-rye";
  return { family: "rye-recipe-bourbon", style };
}

export function classifyMashbill(input: { grains: readonly GrainShare[]; isPartial: boolean }): Assignment {
  const grains = input.grains
    // Round as numeric(5,2) stores a positive share: half up on the decimal text, which differs from roundShare for 1.255.
    // A value JavaScript prints with an exponent (below 1e-6) gives NaN here and is filtered out, as it would store as 0.00.
    .map(({ grain, percent }) => ({ grain, percent: Math.round(Number(`${Number(percent)}e2`)) / 100 }))
    .filter(({ grain, percent }) => grain.trim() !== "" && Number.isFinite(percent) && percent > 0);
  if (grains.length === 0) return UNKNOWN;
  if (!input.isPartial) return classifyKnownGrains(grains);

  const total = roundShare(grains.reduce((sum, grain) => sum + grain.percent, 0));
  const missing = roundShare(100 - total);
  if (missing <= 1) return classifyKnownGrains(grains);

  // The missing share could be any new grain (Oats stands for any uncommon one), or more of the largest uncommon grain listed:
  // the standard grains are already among the six, and a smaller uncommon grain cannot reach a line the largest does not.
  const uncommon = new Map<string, number>();
  for (const { grain, percent } of grains) {
    const family = grainFamily(grain);
    if (!["corn", "rye", "wheat", "malt"].includes(family)) uncommon.set(family, (uncommon.get(family) ?? 0) + percent);
  }
  const largest = [...uncommon].sort((a, b) => b[1] - a[1])[0]?.[0];
  const [first = UNKNOWN, ...rest] = [...["Corn", "Rye", "Wheat", "Malted Barley", "Barley", "Oats"], ...(largest ? [largest] : [])]
    .map((grain) => classifyKnownGrains([...grains, { grain, percent: missing }]));
  if (rest.some(({ family }) => family !== first.family)) return UNKNOWN;
  if (rest.some(({ style }) => style !== first.style)) return { family: first.family, style: null };
  return first;
}

export function styleColumns(input: {
  grains: readonly GrainShare[];
  isPartial: boolean;
  isGeneric: boolean;
  picked: Assignment | null;
}): { styleFamily: string; styleLevel: string | null; stylePicked: boolean } {
  const assignment = input.picked ?? (input.isGeneric ? UNKNOWN : classifyMashbill(input));
  return { styleFamily: assignment.family, styleLevel: assignment.style, stylePicked: input.picked !== null };
}
