import type { LabelListState } from "./list-types";

/** Which groups are folded, by group key. Client-only: not in the URL, and it carries across pages (spec 5.9). */
export type FoldState = Readonly<Record<string, true>>;

export function toggleFold(s: FoldState, key: string): FoldState {
  if (s[key]) {
    const { [key]: _gone, ...rest } = s;
    return rest;
  }
  return { ...s, [key]: true };
}

/** Collapse All folds every group on the page; once they are all folded it expands them, leaving other pages' folds alone. */
export function foldAll(s: FoldState, keys: readonly string[]): FoldState {
  if (keys.length > 0 && keys.every((k) => s[k])) {
    const next = { ...s };
    for (const k of keys) delete next[k];
    return next;
  }
  const next: Record<string, true> = { ...s };
  for (const k of keys) next[k] = true;
  return next;
}

export function foldToggleLabel(s: FoldState, keys: readonly string[]): "Collapse All" | "Expand All" | null {
  if (keys.length === 0) return null;
  return keys.every((k) => s[k]) ? "Expand All" : "Collapse All";
}

/** A rail jump opens the group the row is in. */
export function unfoldFor(s: FoldState, key: string | null): FoldState {
  return key !== null && s[key] ? toggleFold(s, key) : s;
}

export type ChipText = { label: "Category" | "Brand" | "Mashbill Style" | "Incomplete"; suffix: string | null; active: boolean };

/** "Category · Scotch Whisky" for one (Mashbill Style reads "Wheated Bourbon · Medium wheat"), "Category · 2" for several; Incomplete reads "Any", a kind or a count. */
export function chipText(kind: ChipText["label"], names: readonly string[], incomplete?: LabelListState["incomplete"]): ChipText {
  if (kind === "Incomplete") {
    if (incomplete === "any") return { label: kind, suffix: "Any", active: true };
    if (!incomplete || incomplete.length === 0) return { label: kind, suffix: null, active: false };
    return { label: kind, suffix: incomplete.length === 1 ? (names[0] ?? "1") : String(incomplete.length), active: true };
  }
  if (names.length === 0) return { label: kind, suffix: null, active: false };
  return { label: kind, suffix: names.length === 1 ? names[0]! : String(names.length), active: true };
}
