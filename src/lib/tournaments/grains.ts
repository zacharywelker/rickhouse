import { FAMILIES, type Assignment, type StyleKey } from "../mashbill-styles/catalog";
import type { MashbillInput } from "./types";

/** A sort key part: numbers and strings, compared left to right. Every index holds one type across all keys. */
export type Comparable = readonly (number | string)[];

/** A grain must hold at least this many points to define a mashbill's style. A smaller share is too minor. */
export const FLAVORING_MIN = 10;
/** Shares are compared in bands this many points wide, so 21% and 20% rye count as the same. */
export const SHARE_BAND = 5;
/** With no flavoring grain, a recipe this malted-barley-heavy is a malt whiskey. */
const MALT_CLASS_MIN = 51;

const UNKNOWN = Number.POSITIVE_INFINITY;
const band = (share: number): number => Math.floor(share / SHARE_BAND);

/** Free text as a lookup key: trimmed, lowercase, runs of whitespace collapsed. */
const normalize = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, " ");

/** Which family a grain name belongs to. Names are free text, so match on the words; any other name is its own family. */
export function grainFamily(name: string): string {
  const n = normalize(name);
  if (/\bcorn\b/.test(n)) return "corn";
  if (/\bwheat\b/.test(n)) return "wheat";
  if (/\brye\b/.test(n)) return "rye";
  if (n.includes("barley") || n === "malt") return "malt";
  return n;
}

type Typical = { family: string; share: number } | "four grain";

/** Where a stored style sits when there are no grains to read: its typical flavoring grain and share. Judgment calls; tune here. */
const TYPICAL: Partial<Record<StyleKey, Typical>> = {
  "traditional-rye": { family: "rye", share: 12 },
  "medium-rye": { family: "rye", share: 18 },
  "high-rye": { family: "rye", share: 30 },
  "traditional-wheat": { family: "wheat", share: 15 },
  "medium-wheat": { family: "wheat", share: 20 },
  "high-wheat": { family: "wheat", share: 40 },
  "barely-legal-rye": { family: "rye", share: 53 },
  "standard-rye": { family: "rye", share: 70 },
  "high-rye-whiskey": { family: "rye", share: 95 },
};

function typicalOf({ family, style }: Assignment): Typical | null {
  if (family === "four-grain-bourbon") return "four grain";
  if (family === "wheated-bourbon" && style === null) return { family: "wheat", share: 15 };
  return (style !== null ? TYPICAL[style] : undefined) ?? null;
}

/** A recipe's share per grain family, summed over its grains (a grain whose percent is not a number is dropped). */
function familyShares(grains: readonly { grain: string; percent: number }[]): Map<string, number> {
  const shares = new Map<string, number>();
  for (const { grain, percent } of grains) {
    if (!Number.isFinite(percent)) continue;
    const family = grainFamily(grain);
    shares.set(family, (shares.get(family) ?? 0) + percent);
  }
  return shares;
}

const FAMILY_WORD: Partial<Record<Assignment["family"], string>> = {
  "wheated-bourbon": "Wheated",
  "four-grain-bourbon": "Four grain",
  "uncommon-grain-bourbon": "Uncommon grain",
};

/**
 * The word a flight's title takes from its mashbills' stored styles, or null. Null when any mashbill is missing, a
 * blend or Unknown. A style shared by all is named; else a family shared by all is named when it has a word of its own
 * (wheated, four grain, uncommon grain). A rye category already says rye, and a Rye-recipe Bourbon style does not apply to it.
 */
export function flightStyleWord(mashbills: readonly (MashbillInput | null)[], category: string | null): string | null {
  const assigned = mashbills.map((m) => (m === null || m.kind === "blend" ? null : m.assigned));
  const first = assigned[0];
  if (!first || assigned.some((a) => a === null)) return null;
  const all = assigned as Assignment[];
  const ryeCategory = category !== null && /rye/i.test(category);
  if (first.style !== null && all.every((a) => a.style === first.style)) {
    if (first.family === "rye-recipe-bourbon") return ryeCategory ? null : styleName(first);
    if (first.family === "rye-whiskey") {
      // "rye" in the category says it; else the style says it. Only with no category does "whiskey" have to be said.
      const base = { "barely-legal-rye": "Barely legal", "standard-rye": "Standard", "high-rye-whiskey": "High-rye" }[first.style as string];
      if (base === undefined) return null;
      if (ryeCategory) return base;
      return base === "High-rye" ? (category === null ? "High-rye whiskey" : base) : `${base} rye`;
    }
    return styleName(first);
  }
  return all.every((a) => a.family === first.family) ? FAMILY_WORD[first.family] ?? null : null;
}

function styleName({ family, style }: Assignment): string | null {
  return FAMILIES.find((f) => f.key === family)?.styles.find((s) => s.key === style)?.name ?? null;
}

// Class kinds, in sort order.
const CORN = 0;
const ONE = 1;
const MANY = 2;
const MALT = 3;
const BLEND = 4;

/**
 * A mashbill as a sort key: a class (corn-dominant, one flavoring grain, several, malt, blend) then the flavoring
 * grains' shares and the malted barley share, each in bands of 5 points. `exact` holds the same without banding, for
 * tie-breaks. Null when there is nothing to compare. A share the data does not give sorts after every known one.
 */
export function mashbillKey(mashbill: MashbillInput | null): { band: Comparable; exact: Comparable } | null {
  if (mashbill === null) return null;
  if (mashbill.kind === "blend") return { band: [BLEND], exact: [BLEND] };

  // Real grains decide whenever the recipe is complete, even when a hand pick disagrees with them.
  const grains = mashbill.kind === "recipe" && !mashbill.partial ? mashbill.grains.filter((g) => Number.isFinite(g.percent)) : [];
  if (grains.length === 0) {
    // A generic, partial or grainless mashbill is placed by the typical shares of its stored style.
    const typical = typicalOf(mashbill.assigned);
    if (typical === null) return null;
    if (typical === "four grain") {
      const unknown = [MANY, "2rye+wheat", UNKNOWN, UNKNOWN, UNKNOWN];
      return { band: unknown, exact: unknown };
    }
    return { band: [ONE, typical.family, band(typical.share), UNKNOWN], exact: [ONE, typical.family, typical.share, UNKNOWN] };
  }

  const shares = familyShares(grains);
  const corn = shares.get("corn") ?? 0;
  const malt = shares.get("malt") ?? 0;
  const flavoring = [...shares]
    .filter(([family, share]) => family !== "corn" && family !== "malt" && share >= FLAVORING_MIN)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  if (flavoring.length === 0) {
    if (malt >= MALT_CLASS_MIN) return { band: [MALT, "", band(malt)], exact: [MALT, "", malt] };
    return { band: [CORN, "", band(corn), band(malt)], exact: [CORN, "", corn, malt] };
  }
  const kind = flavoring.length === 1 ? ONE : MANY;
  const names = flavoring.map(([family]) => family).join("+");
  const klass = kind === ONE ? names : `${flavoring.length}${names}`;
  return {
    band: [kind, klass, ...flavoring.map(([, share]) => band(share)), band(malt)],
    exact: [kind, klass, ...flavoring.map(([, share]) => share), malt],
  };
}

/** A mashbill as it reads on a flight's label: its name, else the recipe's shares ("75/21/4"), else the style. */
export function mashbillDisplay(mashbill: MashbillInput): string {
  if (mashbill.kind === "blend") return "Blend";
  if (mashbill.kind === "generic") return mashbill.style.trim();
  const name = mashbill.name?.trim();
  if (name) return name;
  return [...mashbill.grains]
    .sort((a, b) => b.percent - a.percent)
    .map((g) => String(Math.round(g.percent)))
    .join("/");
}
