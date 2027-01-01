"use client";

import { STYLE_TOKEN_ORDER, styleTokenLabel, toggleStyleToken, type StyleToken } from "@/lib/mashbill-styles/filter";
import type { StyleFacet } from "@/lib/mashbill-styles/filter-query";
import { CheckRow, Count } from "./check-row";

const familyOf = (token: StyleToken) => token.split("/")[0]!;
const isStyle = (token: StyleToken) => token.includes("/");

/**
 * The rows, with no state of their own: what is listed (facets and picked tokens only), how each is ticked, and what a click hands over.
 * A family is ticked only when the family itself is picked; styles picked on their own, even all of them, make it mixed, because a ticked
 * family must mean every mashbill of the family, including styles added later.
 */
export function StyleRows({ facets, picked, onPick, showCounts }: { facets: StyleFacet[]; picked: StyleToken[]; onPick: (next: StyleToken[]) => void; showCounts: boolean }) {
  const counts = new Map(facets.map((f) => [f.token, f.count]));
  // A picked token stays listed even when no label has it now, so it can be turned off.
  const available = STYLE_TOKEN_ORDER.filter((token) => counts.has(token) || picked.includes(token));
  if (available.length === 0) return <p className="px-3 py-6 text-center text-sm text-muted-foreground">No mashbills on your labels yet.</p>;

  const stateOf = (token: StyleToken): boolean | "mixed" => {
    if (picked.includes(token)) return true;
    if (isStyle(token)) return picked.includes(familyOf(token));
    return picked.some((t) => t.startsWith(`${token}/`)) ? "mixed" : false;
  };

  return (
    <div role="group" aria-label="Mashbill style" className="max-h-72 min-h-0 flex-1 overflow-y-auto p-1">
      {available.map((token) => {
        // A style sits under its family's row; with no row above it, it stands alone with its whole name.
        const under = isStyle(token) && available.includes(familyOf(token));
        const [family, style] = styleTokenLabel(token).split(" · ") as [string, string | undefined];
        return (
          <CheckRow key={token} checked={stateOf(token)} onToggle={() => onPick(toggleStyleToken(picked, token, available))} className={under ? "pl-8" : undefined}>
            <span className="min-w-0 flex-1 truncate">
              {under ? (
                <>
                  <span className="sr-only">{family} · </span>
                  {style}
                </>
              ) : (
                styleTokenLabel(token)
              )}
            </span>
            {showCounts ? <Count n={counts.get(token) ?? 0} /> : null}
          </CheckRow>
        );
      })}
    </div>
  );
}

/**
 * The mashbill families and styles on the account's labels, for the Collection and the Labels list. The picks come from the
 * page's filter hook, which keeps them optimistically while a navigation is pending, so this list has no state of its own.
 */
export function StyleChecklist({ facets, selected, onChange, showCounts }: { facets: StyleFacet[]; selected: StyleToken[]; onChange: (next: StyleToken[]) => void; showCounts: boolean }) {
  return <StyleRows facets={facets} picked={selected} onPick={onChange} showCounts={showCounts} />;
}
