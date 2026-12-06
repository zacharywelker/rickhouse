"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ADD_CHIP } from "@/components/sheet/chip-styles";
import { flattenWheel, findFlavors, flavorWord } from "@/lib/journal/flavors";
import { WHEELS, type WheelId } from "@/lib/tasting-wheels";
import { cn } from "@/lib/utils";
import { FlavorWheelDialog } from "./flavor-wheel-dialog";
import { ROW, ROW_LABEL } from "./notes-row";
import { RingIcon } from "./wheel-ring";

const MENU = "absolute top-[29px] left-0 z-10 w-[330px] border border-foreground bg-background py-[3px] shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]";
const CAPSULE = "inline-flex h-[26px] items-center rounded-full border border-foreground bg-foreground px-[11px] text-[13px] leading-none font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The Flavors row (the mock's `flavorRow` and `fmHTML`, journal-interactive-final.html lines 482-492): chosen flavors as ink capsules
 * (a click removes one), a dashed "+ Flavors" chip that becomes a find-as-you-type chip, and a small ring button for the wheel.
 * `tags` are the stored keys; the screen shows their words.
 */
export function FlavorRow({ wheelId, subject, tags, onChange }: { wheelId: WheelId; subject: string; tags: string[]; onChange: (tags: string[]) => void }) {
  const all = useMemo(() => flattenWheel(WHEELS[wheelId]), [wheelId]);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [dialog, setDialog] = useState(false);
  const listId = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const ringRef = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const refocus = useRef(false);
  const matches = useMemo(() => findFlavors(all, query, tags), [all, query, tags]);
  const typed = query.trim() !== "";
  // Row 0 is "Browse the flavor wheel"; the matches follow, and the first match is the active one until the arrows move it.
  const current = active >= 0 ? Math.min(active, matches.length) : matches.length > 0 ? 1 : -1;
  const categories = WHEELS[wheelId].categories.length;

  useEffect(() => {
    if (finding) input.current?.focus();
    else if (refocus.current) { refocus.current = false; addRef.current?.focus(); }
  }, [finding]);

  const close = (focusChip: boolean) => { refocus.current = focusChip; setFinding(false); setQuery(""); setActive(-1); };
  const add = (key: string) => { onChange([...tags, key]); setQuery(""); setActive(-1); };
  const openWheel = () => { setDialog(true); setFinding(false); setQuery(""); setActive(-1); };
  const choose = (index: number) => { if (index === 0) openWheel(); else if (matches[index - 1]) add(matches[index - 1]!.key); };
  const wheelButton = (className: string, size: number) => (
    <button type="button" ref={ringRef} aria-label="Open the flavor wheel" title="Flavor wheel" onClick={openWheel} className={className}>
      <RingIcon size={size} />
    </button>
  );

  return (
    <div className={ROW}>
      <span className={ROW_LABEL}>Flavors</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {tags.map((key) => (
          <button key={key} type="button" aria-label={`Remove ${flavorWord(key)}`} onClick={() => onChange(tags.filter((tag) => tag !== key))} className={CAPSULE}>{flavorWord(key)}</button>
        ))}
        {finding ? (
          <span
            ref={box} className="relative inline-block"
            // Leaving the chip (and its menu) closes it, as in the mock's outside-click rule.
            onBlur={(event) => { if (!box.current?.contains(event.relatedTarget)) close(false); }}
          >
            <span className="inline-flex h-[25px] items-center gap-1.5 border border-foreground bg-card px-2 text-[12px] focus-within:ring-2 focus-within:ring-ring">
              <input
                ref={input} role="combobox" aria-label="Find a flavor" placeholder="Find a flavor…" autoComplete="off" value={query}
                aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
                onChange={(event) => { setQuery(event.target.value); setActive(-1); }}
                onKeyDown={(event) => {
                  const rows = matches.length + 1;
                  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
                  else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const from = current < 0 ? 0 : current;
                    setActive(event.key === "ArrowDown" ? (current < 0 ? 0 : (from + 1) % rows) : (from + rows - 1) % rows);
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    if (current >= 0) choose(current);
                  }
                }}
                className="w-[150px] border-0 bg-transparent p-0 text-[12px] outline-none placeholder:text-muted-foreground"
              />
              {wheelButton("-mr-1 inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", 17)}
            </span>
            <div className={MENU}>
              <div id={listId} role="listbox" aria-label="Flavors">
                {/* Keep focus in the box so its blur does not close the menu before the click lands. */}
                <div id={`${listId}-0`} role="option" aria-selected={current === 0} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(0)}
                  className={cn("flex cursor-pointer items-center gap-2.5 border-b border-foreground/18 bg-foreground/5 px-2.5 py-2 hover:bg-foreground/10", current === 0 && "bg-foreground/10")}>
                  <RingIcon size={30} />
                  <span>
                    <b className="block text-[13px] font-semibold">Browse the flavor wheel</b>
                    <small className="block text-[11px] text-muted-foreground">{categories} categories. Tap a slice to see its flavors.</small>
                  </span>
                </div>
                {matches.map((match, i) => (
                  <div key={match.key} id={`${listId}-${i + 1}`} role="option" aria-selected={current === i + 1} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(i + 1)}
                    className={cn("flex cursor-pointer items-center justify-between px-2.5 py-[5px] text-[13px] hover:bg-foreground/7", current === i + 1 && "bg-foreground/7")}>
                    <span>{match.word}</span>
                    <small className="text-[11px] text-muted-foreground">{match.category}</small>
                  </div>
                ))}
              </div>
              {!typed ? <div className="px-2.5 py-1.5 text-xs text-muted-foreground">…or type a flavor above</div> : null}
              {typed && matches.length === 0 ? <div className="px-2.5 py-1.5 text-xs text-muted-foreground">No flavor matches. Try the wheel.</div> : null}
            </div>
          </span>
        ) : (
          <>
            <button type="button" ref={addRef} onClick={() => setFinding(true)} className={ADD_CHIP}>+ Flavors</button>
            {wheelButton("inline-flex size-[25px] items-center justify-center border border-foreground bg-background hover:bg-foreground/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", 19)}
          </>
        )}
      </div>
      <FlavorWheelDialog wheelId={wheelId} subject={subject} tags={tags} onChange={onChange} open={dialog} onOpenChange={setDialog} returnFocus={() => ringRef.current?.focus()} />
    </div>
  );
}
