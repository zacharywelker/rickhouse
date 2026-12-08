"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useLayoutEffect, useRef, useState } from "react";
import { flavorWord } from "@/lib/journal/flavors";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import { fitChips } from "@/lib/journal/fit-chips";

const GAP = 5;
const capsule = "inline-flex h-5 items-center rounded-full border border-foreground/45 px-2 text-[11.5px]";

/**
 * A history row's flavor words as capsules, never more than two lines: the ones that do not fit become a final "+N" capsule. The capsules sit in a
 * box clipped to two lines (so nothing flashes before the first measure); a layout effect measures every capsule and the box and decides how many
 * to show, again whenever the box resizes or the fonts load. What is measured does not depend on what is shown, so it cannot loop. A click on a
 * capsule filters to that flavor without selecting the row. Mock: `flavorChips` and `.fcs` (lines 75, 238, 640).
 */
export function RowFlavors({ tags, url, rowId }: { tags: string[]; url: JournalUrl; rowId: number }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(tags.length);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const widths = [...element.querySelectorAll<HTMLElement>("[data-chip]")].map((chip) => chip.offsetWidth);
      const plus = element.querySelector<HTMLElement>("[data-plus-size]")?.offsetWidth ?? 0;
      setShown(fitChips(widths, plus, element.clientWidth, GAP, 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    let live = true;
    void document.fonts?.ready.then(() => { if (live) measure(); });
    return () => { live = false; observer.disconnect(); };
  }, [tags]);

  if (tags.length === 0) return null;
  const hidden = tags.slice(shown).map(flavorWord);
  return (
    <div ref={box} data-testid="row-flavors" className="relative mt-1 flex max-h-[45px] flex-wrap gap-[5px] overflow-hidden">
      {tags.map((key, index) => (
        <span key={key} className="contents">
          {index === shown && hidden.length > 0 ? (
            <span role="img" data-testid="row-flavors-more" title={hidden.join(", ")} aria-label={`${hidden.length} more: ${hidden.join(", ")}`} className={capsule}>+{hidden.length}</span>
          ) : null}
          <button
            type="button"
            data-chip
            data-testid="row-flavor"
            tabIndex={index < shown ? undefined : -1}
            title={`Show only tastings with ${flavorWord(key)}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              router.push(journalHref({ ...url, flavor: key.split("/").pop(), page: 1, sel: rowId }) as Route);
            }}
            className={`${capsule} cursor-pointer text-foreground hover:bg-foreground/10 ${index < shown ? "" : "invisible"}`}
          >
            {flavorWord(key)}
          </button>
        </span>
      ))}
      {/* The widest the "+N" capsule can be, for measuring only. */}
      <span aria-hidden="true" data-plus-size className={`${capsule} invisible absolute`}>+{tags.length}</span>
    </div>
  );
}
