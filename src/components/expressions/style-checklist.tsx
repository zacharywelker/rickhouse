"use client";

import * as React from "react";
import { STYLE_TOKEN_ORDER, parseStyleTokens, styleTokenLabel, toggleStyleToken, type StyleToken } from "@/lib/mashbill-styles/filter";
import type { StyleFacet } from "@/lib/mashbill-styles/filter-query";
import { CheckRow, Count } from "./check-row";

const familyOf = (token: StyleToken) => token.split("/")[0]!;
const isStyle = (token: StyleToken) => token.includes("/");

/** The mashbill families and styles on the account's labels, each style indented under its family. Used by the Collection and the Labels list. */
export function StyleChecklist({ facets, selected, onChange, showCounts }: { facets: StyleFacet[]; selected: StyleToken[]; onChange: (next: StyleToken[]) => void; showCounts: boolean }) {
  const picked = parseStyleTokens(selected.join(","));
  const counts = new Map(facets.map((f) => [f.token, f.count]));
  // A picked token stays in the list even when no label has it now, so it can be turned off; its family is shown above it.
  const shown = new Set([...counts.keys(), ...picked]);
  for (const token of [...shown]) if (isStyle(token)) shown.add(familyOf(token));
  const available = STYLE_TOKEN_ORDER.filter((token) => shown.has(token));
  if (available.length === 0) return <p className="px-3 py-6 text-center text-sm text-muted-foreground">No mashbills on your labels yet.</p>;

  const childrenOf = (family: StyleToken) => available.filter((t) => isStyle(t) && familyOf(t) === family);
  const stateOf = (token: StyleToken): boolean | "mixed" => {
    if (picked.includes(token) || (isStyle(token) && picked.includes(familyOf(token)))) return true;
    if (isStyle(token)) return false;
    const children = childrenOf(token);
    const ticked = children.filter((t) => picked.includes(t)).length;
    if (children.length > 0 && ticked === children.length) return true;
    return ticked > 0 ? "mixed" : false;
  };
  const toggle = (token: StyleToken) => {
    // A family whose styles were each ticked on their own is shown ticked, so one click clears all of them.
    if (!isStyle(token) && stateOf(token) === true && !picked.includes(token)) onChange(picked.filter((t) => familyOf(t) !== token));
    else onChange(toggleStyleToken(picked, token, available));
  };

  return (
    <div role="group" aria-label="Mashbill style" className="max-h-72 overflow-y-auto p-1">
      {available.map((token) => (
        <CheckRow key={token} checked={stateOf(token)} onToggle={() => toggle(token)} label={styleTokenLabel(token)} className={isStyle(token) ? "pl-8" : undefined}>
          <span className="min-w-0 flex-1 truncate">{isStyle(token) ? styleTokenLabel(token).split(" · ")[1] : styleTokenLabel(token)}</span>
          {showCounts ? <Count n={counts.get(token) ?? 0} /> : null}
        </CheckRow>
      ))}
    </div>
  );
}
