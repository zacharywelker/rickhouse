"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { bottleTabSub, bottleTabTitle, type TabBottle } from "@/lib/bottles/tab-title";

const TAB = "flex min-w-[7rem] flex-col items-start border-b-[3px] px-3 py-1.5 text-left text-[13px] leading-tight";

/** The bottles of one label as tabs. Arrow keys move focus between them; the end of the strip is the way to add one. */
export function BottleTabs({
  bottles,
  selected,
  movingHere,
  addHref,
  onAdd,
  onSelect,
  idPrefix,
}: {
  bottles: TabBottle[];
  selected: number | "new" | null;
  movingHere?: number;
  addHref: string | null;
  /** A plain click on the add link goes through this (the unsaved-changes guard) instead of navigating at once; middle-click and the like keep the link. */
  onAdd?: () => void;
  onSelect: (id: number) => void;
  /** Wires the tabs to a tabpanel: each tab gets `${idPrefix}-tab-<id>` and `aria-controls` `${idPrefix}-panel`, which the panel carries (with `aria-labelledby` the selected tab's id). */
  idPrefix?: string;
}) {
  const listRef = React.useRef<HTMLDivElement>(null);
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const tabs = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const at = tabs.indexOf(document.activeElement as HTMLElement);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    if (at < 0 || !next) return;
    event.preventDefault();
    next.focus();
  };
  const tab = (key: string, title: string, sub: string, on: boolean, onClick?: () => void) => (
    <button
      key={key}
      type="button"
      role="tab"
      id={idPrefix ? `${idPrefix}-tab-${key}` : undefined}
      aria-controls={idPrefix ? `${idPrefix}-panel` : undefined}
      aria-selected={on}
      onClick={onClick}
      className={cn(TAB, on ? "border-foreground font-bold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      <span>{title}</span>
      {sub ? <span className="text-[11px] font-normal text-muted-foreground">{sub}</span> : null}
    </button>
  );
  return (
    <div ref={listRef} role="tablist" aria-label="Bottles of this label" onKeyDown={onKeyDown} className="flex flex-wrap items-end border-b border-border">
      {bottles.map((b) =>
        tab(String(b.id), bottleTabTitle(b), b.id === movingHere ? "Moving here" : bottleTabSub(b), b.id === movingHere || b.id === selected, () => onSelect(b.id)),
      )}
      {selected === "new" ? tab("new", "New bottle", "Not saved yet", true) : null}
      {selected !== "new" && addHref ? (
        <Link
          href={addHref as Route}
          onClick={(event) => {
            if (!onAdd || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onAdd();
          }}
          className="ml-2 self-center px-2 py-1.5 text-[13px] text-muted-foreground hover:text-foreground">
          + Add a bottle of this
        </Link>
      ) : null}
    </div>
  );
}
