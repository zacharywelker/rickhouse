import type { SmartSettings } from "./settings";
import type { SmartBottle, SpiritGroup } from "./types";

/** How far apart two spirit groups are: 0 same, 2 bourbon/rye, 4 malt with either, 3 anything with `other`. */
export function affinity(a: SpiritGroup, b: SpiritGroup): number {
  if (a === b) return 0;
  if (a === "other" || b === "other") return 3;
  return a !== "malt" && b !== "malt" ? 2 : 4;
}

const MIN_STYLE_BOTTLES = 3;

function mashbillRealm(b: SmartBottle, styleCounts: Map<string, number>): string {
  const m = b.mashbill;
  if (!m) return "none";
  if (m.kind === "blend") return "blend";
  const { family, style } = m.assigned;
  if (family === "unknown") return "unknown";
  const full = `${family}/${style}`;
  return style !== null && (styleCounts.get(full) ?? 0) >= MIN_STYLE_BOTTLES ? full : family;
}

/**
 * Bottle id to realm key. Parts are joined with `|` (no part can contain it
 * except free text, which is stripped); only switches that are on contribute.
 */
export function realmKeys(bottles: readonly SmartBottle[], s: SmartSettings): Map<number, string> {
  const styleCounts = new Map<string, number>();
  if (s.mgrp) {
    for (const b of bottles) {
      const m = b.mashbill;
      if (m && m.kind !== "blend" && m.assigned.family !== "unknown" && m.assigned.style !== null) {
        const k = `${m.assigned.family}/${m.assigned.style}`;
        styleCounts.set(k, (styleCounts.get(k) ?? 0) + 1);
      }
    }
  }
  const clean = (t: string) => t.replaceAll("|", " ").trim().toLowerCase();
  const out = new Map<number, string>();
  for (const b of bottles) {
    const parts: string[] = [];
    if (s.type) parts.push(b.spiritGroup === "other" ? `other:${clean(b.category ?? "")}` : b.spiritGroup);
    if (s.fin) parts.push(b.finished ? "finished" : "plain");
    if (s.dgrp) parts.push(clean(b.distilleries[0] ?? ""));
    if (s.mgrp) parts.push(mashbillRealm(b, styleCounts));
    out.set(b.id, parts.join("|"));
  }
  return out;
}
