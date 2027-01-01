import { FAMILIES } from "./catalog";

/** "wheated-bourbon", "wheated-bourbon/medium-wheat", "wheated-bourbon/none" (the family's mashbills with no style) or "unknown". */
export type StyleToken = string;

/** The mashbills of a family that has styles but were not given one. */
export const NO_STYLE = "none";

/** Catalog order: each family, then its styles, then its none token; the next family; unknown last. */
export const STYLE_TOKEN_ORDER: readonly string[] = [
  ...FAMILIES.flatMap((f) => [f.key, ...f.styles.map((s) => `${f.key}/${s.key}`), ...(f.styles.length > 0 ? [`${f.key}/${NO_STYLE}`] : [])]),
  "unknown",
];

/** From a URL: drops anything not in the catalog, drops a family's styles when the family is there, and puts the rest in catalog order, unknown last. */
export function parseStyleTokens(raw: string | null): StyleToken[] {
  const known = new Set((raw ?? "").split(",").map((t) => t.trim()).filter((t) => STYLE_TOKEN_ORDER.includes(t)));
  return STYLE_TOKEN_ORDER.filter((t) => known.has(t) && !(t.includes("/") && known.has(t.split("/")[0]!)));
}

export function styleTokenLabel(token: StyleToken): string {
  const [familyKey, styleKey] = token.split("/");
  const family = FAMILIES.find((f) => f.key === familyKey);
  if (!family) return "Unknown";
  if (styleKey === undefined) return family.name;
  if (styleKey === NO_STYLE) return `${family.name} · No style`;
  const style = family.styles.find((s) => s.key === styleKey);
  return style ? `${family.name} · ${style.name}` : family.name;
}

/** Tick or untick one row. `available` is the tokens the list shows. */
export function toggleStyleToken(selected: readonly StyleToken[], token: StyleToken, available: readonly StyleToken[]): StyleToken[] {
  const current = parseStyleTokens(selected.join(","));
  const family = token.split("/")[0]!;
  let next: string[];
  if (token.includes("/") && current.includes(family)) {
    // A ticked family shows its styles ticked: unticking one keeps the others.
    next = [...current.filter((t) => t !== family), ...available.filter((t) => t.startsWith(`${family}/`) && t !== token)];
  } else if (current.includes(token)) {
    next = current.filter((t) => t !== token);
  } else {
    next = [...current, token];
  }
  return parseStyleTokens(next.join(","));
}
