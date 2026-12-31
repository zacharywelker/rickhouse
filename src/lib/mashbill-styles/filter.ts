import { FAMILIES, assignmentLabel, parseChoice } from "./catalog";

/** "wheated-bourbon", "wheated-bourbon/medium-wheat" or "unknown". */
export type StyleToken = string;

/** Catalog order: each family, then its styles, then the next family; unknown last. */
export const STYLE_TOKEN_ORDER: readonly string[] = [...FAMILIES.flatMap((f) => [f.key, ...f.styles.map((s) => `${f.key}/${s.key}`)]), "unknown"];

/** From a URL: drops anything not in the catalog, drops a family's styles when the family is there, and puts the rest in catalog order, unknown last. */
export function parseStyleTokens(raw: string | null): StyleToken[] {
  const known = new Set((raw ?? "").split(",").map((t) => t.trim()).filter((t) => STYLE_TOKEN_ORDER.includes(t)));
  return STYLE_TOKEN_ORDER.filter((t) => known.has(t) && !(t.includes("/") && known.has(t.split("/")[0]!)));
}

export function styleTokenLabel(token: StyleToken): string {
  const assignment = parseChoice(token);
  return assignment ? assignmentLabel(assignment) : "Unknown";
}

/** Tick or untick one row. `available` is the tokens the list shows. */
export function toggleStyleToken(selected: readonly StyleToken[], token: StyleToken, available: readonly StyleToken[]): StyleToken[] {
  const family = token.split("/")[0]!;
  const isStyle = token.includes("/");
  let next: string[];
  if (isStyle && selected.includes(family)) {
    // A ticked family shows its styles ticked: unticking one keeps the others.
    next = [...selected.filter((t) => t !== family), ...available.filter((t) => t.startsWith(`${family}/`) && t !== token)];
  } else if (selected.includes(token)) {
    next = selected.filter((t) => t !== token);
  } else {
    next = [...selected, token];
  }
  return parseStyleTokens(next.join(","));
}
