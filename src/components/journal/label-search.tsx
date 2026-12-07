"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { Search } from "lucide-react";
import { journalPickAction } from "@/app/(app)/journal/actions";
import { categoryColorVar } from "@/lib/bottles/category-color";
import { newLabelHref } from "@/lib/nav-search/search";
import type { PickLabelWithWheel as PickLabel } from "@/lib/nav-search/journal-pick";
import { labelFullName } from "@/lib/journal/label-name";
import type { FieldGroup } from "@/db/schema";

const DEBOUNCE_MS = 150;

/** The category swatch, from the mock's `.sw` (journal-interactive-final.html line 36). */
export function Swatch({ group }: { group: string }) {
  // The group comes from the categories table's own field_group enum, so it is a FieldGroup at runtime.
  return <i aria-hidden="true" className="mr-[5px] inline-block size-[9px] border border-foreground align-[-1px]" style={{ backgroundColor: categoryColorVar(group as FieldGroup) }} />;
}

function counts(label: PickLabel): string {
  const n = label.bottles.length;
  return `${label.categoryName} · ${n === 0 ? "not in your collection" : `${n} ${n === 1 ? "bottle" : "bottles"} in your collection`}`;
}

/**
 * "Search labels" combobox. Labels only, nothing listed until something is typed; the server action runs 150ms after the last
 * keystroke and an answer for an older query is dropped.
 */
export function LabelSearch({ onPick, autoFocus = false }: { onPick: (label: PickLabel) => void; autoFocus?: boolean }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickLabel[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [answered, setAnswered] = useState("");
  const listId = useId();
  const latest = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const text = query.trim();

  useEffect(() => {
    const request = ++latest.current;
    if (text === "") return;
    const timer = window.setTimeout(() => {
      journalPickAction(text).then((labels) => {
        if (request !== latest.current) return; // an answer for an older query
        setResults(labels);
        setAnswered(text);
        setActive(-1);
      }, () => { if (request === latest.current) { setResults([]); setAnswered(text); } });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  const showing = open && text !== "";
  // The list on screen answers an older query until the current one's answer arrives; it cannot be chosen from meanwhile.
  const ready = answered === text;
  const choose = (label: PickLabel) => { if (!ready) return; setOpen(false); onPick(label); };

  return (
    <div
      ref={box}
      className="relative min-w-[200px] flex-1"
      onBlur={(event) => { if (!box.current?.contains(event.relatedTarget)) setOpen(false); }}
    >
      <Search aria-hidden="true" className="pointer-events-none absolute top-[9px] left-3 size-3.5 text-muted-foreground" />
      <input
        id="pour-search" role="combobox" autoFocus={autoFocus} aria-label="Search labels" placeholder="Search labels" autoComplete="off"
        aria-expanded={showing} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          if (event.target.value.trim() === "") { setResults([]); setActive(-1); }
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (results.length === 0) return;
            event.preventDefault();
            setOpen(true);
            setActive((index) => (event.key === "ArrowDown" ? (index + 1) % results.length : (index <= 0 ? results.length : index) - 1));
          } else if (event.key === "Enter" && showing && ready && results[active]) {
            event.preventDefault();
            choose(results[active]);
          }
        }}
        className="min-h-8 w-full rounded-full border border-foreground/35 bg-transparent py-1.5 pr-3 pl-[34px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {showing ? (
        <div className="absolute inset-x-0 top-[38px] z-10 max-h-[380px] overflow-auto rounded-[8px] border border-foreground bg-background pt-1.5 pb-0.5 shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]">
          <div id={listId} role="listbox" aria-label="Labels" aria-busy={!ready} className={ready ? undefined : "opacity-50"}>
            {results.map((label, index) => (
              <div
                key={label.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}
                // Keep focus in the box so its blur does not close the list before the click lands.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(label)}
                className={`flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-[5px] text-left hover:bg-foreground/6 ${index === active ? "bg-foreground/6" : ""}`}
              >
                <Swatch group={label.categoryGroup} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{labelFullName(label.brand, label.name)}</div>
                  <div className="text-xs text-muted-foreground">{counts(label)}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1 border-t border-foreground/18 px-3.5 py-2 text-[13px] text-muted-foreground">
            <Link href={newLabelHref(text) as Route} className="underline">Not here? Add &ldquo;{text}&rdquo; as a new label</Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
