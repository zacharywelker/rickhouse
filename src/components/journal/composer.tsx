"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DateChip } from "@/components/sheet/date-chip";
import { isoOf } from "@/components/sheet/calendar";
import { CHIP, CHIP_LABEL } from "@/components/sheet/chip-styles";
import { categoryColorVar } from "@/lib/bottles/category-color";
import type { FieldGroup } from "@/db/schema";
import type { PickBottle, PickLabel } from "@/lib/nav-search/journal-pick";
import { cn } from "@/lib/utils";
import { BottleMenu, CHIP_BUTTON, Caret } from "./bottle-menu";
import { blankComposer, type ComposerState, type NoteKey } from "./composer-state";
import { ElsewhereParts } from "./elsewhere";
import { LabelSearch, Swatch } from "./label-search";
import { NotesRow, ROW, ROW_LABEL } from "./notes-row";
import { RatingMeter } from "./rating-meter";

export type { ComposerState } from "./composer-state";

const noSubscription = () => () => {};
const PANEL = "rounded-[8px] border border-foreground bg-background shadow-[3px_3px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)] px-[18px] pt-2.5 pb-3.5";

/** The framed bottle photo slot, from the mock's `.frame` rules (journal-interactive-final.html lines 21-24), in the label's category color. */
function BottleFrame({ group }: { group: string }) {
  return (
    <div
      data-testid="bottle-slot" aria-hidden="true"
      style={{ "--c": categoryColorVar(group as FieldGroup) } as React.CSSProperties}
      className="relative aspect-[3/4] w-full overflow-hidden rounded-[4px] border border-foreground bg-[var(--c)] shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]"
    >
      <span className="absolute inset-x-0 bottom-0 h-1/5 bg-[color-mix(in_srgb,var(--c)_68%,var(--foreground))]" />
      <svg viewBox="0 0 60 100" className="absolute bottom-[11%] left-1/2 h-[68%] -translate-x-1/2 fill-[color-mix(in_srgb,var(--c)_50%,var(--foreground))]">
        <path d="M24 0h12v9c0 6 4 8 6 14 2 5 2 10 2 16v55a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V39c0-6 0-11 2-16 2-6 6-8 6-14z" />
        <rect x="19" y="46" width="22" height="26" rx="1" className="fill-background opacity-90" />
      </svg>
    </div>
  );
}

/**
 * Tonight's pour: the writing area. Saving is Task 7, so `onSave` is only called with the state when given; the flavors row, fill
 * dial and opened tape (Tasks 7 and 8) and edit mode (Task 12) are left to be added between the rows below.
 */
export function Composer({ onSave }: { onSave?: (state: ComposerState) => void }) {
  const [state, setState] = useState<ComposerState>(() => blankComposer());
  const [label, setLabel] = useState<PickLabel | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<NoteKey>>(new Set());
  const [dateTouched, setDateTouched] = useState(false);
  const [returned, setReturned] = useState(false);
  const set = (patch: Partial<ComposerState>) => setState((previous) => ({ ...previous, ...patch }));

  // Today in the viewer's own calendar: empty while rendering on the server, so the server's clock never shows through.
  const today = useSyncExternalStore(noSubscription, () => isoOf(new Date()), () => "");
  const current: ComposerState = { ...state, date: dateTouched ? state.date : today };

  const chooseBottle = (bottle: PickBottle) => set({ bottleId: bottle.id, chosen: true, source: "owned", place: "", fillPct: bottle.fillPct, sealed: !bottle.isOpen, openedOn: bottle.dateOpened ?? "" });
  // Elsewhere keeps its source and place only when it was already the choice; from anywhere else it starts as a bar with no place.
  const chooseElsewhere = () => setState((previous) => {
    const already = previous.chosen && previous.bottleId === null;
    return { ...previous, bottleId: null, chosen: true, source: already ? previous.source : "bar", place: already ? previous.place : "", fillPct: 100, sealed: false, openedOn: "" };
  });
  // What belongs to the bottle or the source; date, rating, notes and tags are what is being written and stay.
  const BOTTLE_RESET = { bottleId: null, chosen: false, source: "bar", place: "", fillPct: 100, sealed: false, openedOn: "" } as const;
  function pick(next: PickLabel) {
    setLabel(next);
    setReturned(false);
    pendingFocus.current = next.bottles.length <= 1; // several bottles open their menu, which takes focus itself
    set({ ...BOTTLE_RESET, labelId: next.id, labelName: next.name });
    if (next.bottles.length === 0) chooseElsewhere();
    else if (next.bottles.length === 1) chooseBottle(next.bottles[0]!);
  }
  const changeLabel = () => { setLabel(null); setReturned(true); set({ ...BOTTLE_RESET, labelId: null, labelName: "" }); };

  // The search box is gone once a label is chosen; hand focus to the next control: the bottle chip, else the source chip, else the date.
  const root = useRef<HTMLElement>(null);
  const pendingFocus = useRef(false);
  useEffect(() => {
    if (!label || !pendingFocus.current) return;
    pendingFocus.current = false;
    root.current?.querySelector<HTMLElement>('[data-testid="bottle-chip"], [data-testid="source-chip"], #pour-date')?.focus();
  }, [label]);

  const elsewhere = state.chosen && state.bottleId === null;
  const owned = (label?.bottles.length ?? 0) > 0;

  return (
    <section ref={root} aria-label="Tonight's pour" className={PANEL}>
      <div className="flex items-center justify-between border-b-2 border-foreground pb-1.5">
        <h2 className="font-display text-xl font-semibold">Tonight&rsquo;s pour</h2>
        <button
          type="button" disabled={!state.chosen} title={state.chosen ? undefined : "Choose which bottle first"} onClick={() => onSave?.(current)}
          className="inline-flex h-[34px] items-center justify-center rounded-[8px] border border-foreground bg-foreground px-4 text-[13px] font-semibold text-background disabled:cursor-not-allowed disabled:opacity-35"
        >
          Save pour
        </button>
      </div>

      <div className={cn("relative", label && "sm:min-h-[146px] sm:pr-[118px]")}>
        {label ? <div className="absolute top-2 right-0 hidden w-[100px] sm:block"><BottleFrame group={label.categoryGroup} /></div> : null}
        <div className={ROW}>
          <span className={ROW_LABEL}>Bottle</span>
          {label ? (
            <>
              <button type="button" onClick={changeLabel} title="Change label" aria-label={`${label.name}, ${label.categoryName}. Change label`} className={CHIP_BUTTON}>
                <span className={CHIP_LABEL}><Swatch group={label.categoryGroup} />{label.categoryName}</span>
                <b className="min-w-0 font-semibold">{label.name}</b>
                <Caret />
              </button>
              <span className="inline-flex items-stretch [&>*+*]:-ml-px">
                {owned ? (
                  <BottleMenu key={label.id} bottles={label.bottles} bottleId={state.bottleId} chosen={state.chosen} onBottle={chooseBottle} onElsewhere={chooseElsewhere} />
                ) : (
                  <span data-testid="elsewhere-label" className={CHIP}><span className="font-semibold">Elsewhere</span></span>
                )}
                {elsewhere ? <ElsewhereParts source={state.source} place={state.place} onSource={(source) => set({ source })} onPlace={(place) => set({ place })} /> : null}
              </span>
            </>
          ) : (
            <LabelSearch autoFocus={returned} onPick={pick} />
          )}
        </div>

        {label ? (
          <>
            <div className={ROW}>
              <span className={ROW_LABEL}>When</span>
              <DateChip id="pour-date" label="Date" value={current.date} max={today || undefined} onChange={(date) => { setDateTouched(true); set({ date }); }} />
              <span className={cn(CHIP, "gap-2")}>
                <span className={CHIP_LABEL}>Rating</span>
                <RatingMeter idPrefix="pour" value={state.rating} onChange={(rating) => set({ rating })} />
              </span>
            </div>
            {/* Flavors row: Task 7. Fill dial and opened tape beside the bottle chip: Task 8. */}
            <NotesRow
              notes={state}
              open={opened}
              onOpen={(key) => setOpened((previous) => new Set(previous).add(key))}
              onChange={(key, value) => set({ [key]: value })}
              onFold={(key) => setOpened((previous) => { const next = new Set(previous); next.delete(key); return next; })}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
