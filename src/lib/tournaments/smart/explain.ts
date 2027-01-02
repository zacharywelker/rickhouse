import { flightStyleWord } from "../grains";
import { pluralizeCategory } from "../pluralize-category";
import type { ResolvedProof, SmartBottle, SpiritGroup } from "./types";

export type FlightNotes = {
  why: string;
  proofText: string;
  outliers: number[];
  estimated: number[];
  fixed: number[];
};

/** An outlier's nearest known neighbour is more than this many proof away. */
const OUTLIER_GAP = 15;

const shortDist = (d: string) => d.replace(/ (Distilling|Distillery|Company|Co\.).*$/i, "");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function noun(group: SpiritGroup, bs: readonly SmartBottle[], count: number): string {
  if (group === "bourbon") return count === 1 ? "bourbon" : "bourbons";
  if (group === "rye") return count === 1 ? "rye" : "ryes";
  if (group === "malt") return count === 1 ? "single malt" : "single malts";
  const cat = bs[0]?.category;
  return cat ? pluralizeCategory(cat, count) : count === 1 ? "bottle" : "bottles";
}

/** The most common non-empty value held by at least 2 bottles, or null. */
function top(bs: readonly SmartBottle[], get: (b: SmartBottle) => string | null | undefined): [string, number] | null {
  const counts = new Map<string, number>();
  for (const b of bs) {
    const k = get(b);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best: [string, number] | null = null;
  for (const e of counts) if (!best || e[1] > best[1]) best = e;
  return best && best[1] >= 2 ? best : null;
}

function realmPhrase(bs: readonly SmartBottle[]): string {
  // `other` bottles split by category, as realmKeys does; a missing category is its own bucket
  const groups = new Map<string, SmartBottle[]>();
  for (const b of bs) {
    const k = b.spiritGroup === "other" ? `other:${(b.category ?? "").trim().toLowerCase()}` : b.spiritGroup;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  if (groups.size > 1) {
    const list = [...groups.values()]
      .map((m) => ({ n: m.length, word: noun((m[0] as SmartBottle).spiritGroup, m, m.length) }))
      .sort((a, b) => b.n - a.n || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
    return `Mixed: ${list.map((x) => `${x.n} ${x.word}`).join(", ")}`;
  }
  const first = bs[0]!;
  const word = flightStyleWord(bs.map((b) => b.mashbill), first.category);
  const finished = bs.filter((b) => b.finished).length;
  const base = `${word ? `${word} ` : ""}${noun(first.spiritGroup, bs, bs.length)}`;
  if (finished === bs.length) return `Finished ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
  return capital(base) + (finished > 0 ? ", some finished" : "");
}

function proofTextOf(bs: readonly SmartBottle[], proofs: ReadonlyMap<number, ResolvedProof>): string {
  const known = bs.map((b) => proofs.get(b.id)?.value ?? null).filter((v): v is number => v !== null);
  if (known.length === 0) return "proof unknown";
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const estimated = bs.filter((b) => proofs.get(b.id)?.kind === "estimated").length;
  const unknown = bs.length - known.length;
  return `${lo === hi ? `${lo} proof` : `${lo} to ${hi} proof`}${estimated ? ` (${estimated} estimated)` : ""}${unknown ? ` (${unknown} unknown)` : ""}`;
}

export function explainFlight(bottles: readonly SmartBottle[], proofs: ReadonlyMap<number, ResolvedProof>): FlightNotes {
  const idsOfKind = (kind: ResolvedProof["kind"]) => bottles.filter((b) => proofs.get(b.id)?.kind === kind).map((b) => b.id);
  const known = bottles.flatMap((b) => {
    const v = proofs.get(b.id)?.value ?? null;
    return v === null ? [] : [{ id: b.id, v }];
  });
  const outlierSet = new Set(
    known.length < 3
      ? []
      : known.filter((k) => Math.min(...known.filter((o) => o !== k).map((o) => Math.abs(o.v - k.v))) > OUTLIER_GAP).map((k) => k.id),
  );
  const notes = {
    proofText: proofTextOf(bottles, proofs),
    outliers: bottles.filter((b) => outlierSet.has(b.id)).map((b) => b.id),
    estimated: idsOfKind("estimated"),
    fixed: idsOfKind("fixed"),
  };
  if (bottles.length === 0) return { why: "", ...notes };

  const parts = [realmPhrase(bottles)];
  const brand = top(bottles, (b) => b.brand);
  if (brand) parts.push(brand[1] === bottles.length ? `all ${brand[0]}` : `${brand[1]} ${brand[0]}`);
  const dist = top(bottles, (b) => (b.distilleries[0] && !/^undisclosed/i.test(b.distilleries[0]) ? shortDist(b.distilleries[0]) : null));
  if (dist && (!brand || dist[0] !== brand[0])) parts.push(dist[1] === bottles.length ? `all from ${dist[0]}` : `${dist[1]} from ${dist[0]}`);
  if (bottles.filter((b) => b.bonded).length >= 2) parts.push("bonded");
  const token = top(bottles, (b) => b.finishTokens[0]);
  if (token) parts.push(`${token[0]} finish`);
  return { why: (known.length === 0 ? "Proof unknown · " : "") + parts.join(" · "), ...notes };
}
