"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { journalLabelAction, savePourAction } from "@/app/(app)/journal/actions";
import { DateChip } from "@/components/sheet/date-chip";
import { isoOf } from "@/components/sheet/calendar";
import { CHIP, CHIP_LABEL } from "@/components/sheet/chip-styles";
import { categoryColorVar } from "@/lib/bottles/category-color";
import type { FieldGroup } from "@/db/schema";
import type { PickBottle, PickLabelWithWheel as PickLabel } from "@/lib/nav-search/journal-pick";
import { journalHref } from "@/lib/journal/url";
import { cn } from "@/lib/utils";
import { BottleMenu, CHIP_BUTTON, Caret } from "./bottle-menu";
import { blankComposer, bottleFields, markSealedFields, origOf, toSave, type ComposerState, type NoteKey } from "./composer-state";
import { ElsewhereParts } from "./elsewhere";
import { FillDial } from "./fill-dial";
import { FlavorRow } from "./flavor-chip";
import { useRegisterComposer, type PourTarget } from "./journal-bridge";
import { LabelSearch, Swatch } from "./label-search";
import { NotesRow, ROW, ROW_LABEL } from "./notes-row";
import { OpenedTape } from "./opened-tape";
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
 * Tonight's pour: the writing area. Save writes the tasting and, when the dial or the tape was used, the bottle (`savePourAction`);
 * edit mode (Task 12) is left to be added between the rows below.
 */
export function Composer() {
  const router = useRouter();
  const [state, setState] = useState<ComposerState>(() => blankComposer());
  const [label, setLabel] = useState<PickLabel | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<NoteKey>>(new Set());
  const [dateTouched, setDateTouched] = useState(false);
  const [returned, setReturned] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const set = (patch: Partial<ComposerState>) => setState((previous) => ({ ...previous, ...patch }));
  const change = (patch: (previous: ComposerState) => Partial<ComposerState>) => setState((previous) => ({ ...previous, ...patch(previous) }));

  // Today in the viewer's own calendar: empty while rendering on the server, so the server's clock never shows through.
  const today = useSyncExternalStore(noSubscription, () => isoOf(new Date()), () => "");
  const current: ComposerState = { ...state, date: dateTouched ? state.date : today };

  // Choosing what is already chosen changes nothing (so a half-saved pour keeps its savedId and the draft stays).
  const chooseBottle = (bottle: PickBottle) => setState((previous) => previous.chosen && previous.bottleId === bottle.id ? previous
    : { ...previous, bottleId: bottle.id, chosen: true, source: "owned", place: "", savedId: null, ...bottleFields(origOf(bottle)) });
  // Elsewhere keeps its source and place only when it was already the choice; from anywhere else it starts as a bar with no place.
  const chooseElsewhere = () => setState((previous) => {
    const already = previous.chosen && previous.bottleId === null;
    if (already) return previous;
    return { ...previous, bottleId: null, chosen: true, source: already ? previous.source : "bar", place: already ? previous.place : "", savedId: null, ...bottleFields({ fillPct: 100, sealed: false, dateOpened: "" }) };
  });
  // What belongs to the bottle or the source; date, rating, notes and tags are what is being written and stay.
  const BOTTLE_RESET = { bottleId: null, chosen: false, source: "bar", place: "", savedId: null, ...bottleFields({ fillPct: 100, sealed: false, dateOpened: "" }) } as const;
  function pick(next: PickLabel) {
    setLabel(next);
    setReturned(false);
    setNote("");
    setError("");
    pendingFocus.current = next.bottles.length <= 1; // several bottles open their menu, which takes focus itself
    // Flavors belong to the label's wheel: keep those that are still on it (changing label within a family), drop the rest.
    change((previous) => ({ ...BOTTLE_RESET, labelId: next.id, labelName: next.name, wheel: next.wheel, tags: next.wheel ? previous.tags.filter((tag) => tag.startsWith(`${next.wheel}/`)) : [] }));
    if (next.bottles.length === 0) chooseElsewhere();
    else if (next.bottles.length === 1) chooseBottle(next.bottles[0]!);
  }
  const changeLabel = () => { setLabel(null); setReturned(true); set({ ...BOTTLE_RESET, labelId: null, labelName: "", wheel: null }); };

  // "Pour another" from the detail pane: an empty writing area with that label and bottle (Elsewhere when it had none), scrolled into view.
  async function pourAnother(target: PourTarget) {
    if (saving) return;
    let next: Awaited<ReturnType<typeof journalLabelAction>>;
    try { next = await journalLabelAction(target.labelId); } catch { setError("Could not load that pour. Try again."); return; }
    if (!next) { setError("That label is gone."); return; }
    setState(blankComposer());
    setOpened(new Set());
    setDateTouched(false);
    pick(next);
    const bottle = next.bottles.find((candidate) => candidate.id === target.bottleId);
    if (target.bottleId === null) chooseElsewhere();
    else if (bottle) chooseBottle(bottle);
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  // startEdit is Task 12's: the pane's "Edit tasting" reaches the bridge, and the composer does nothing with it yet.
  useRegisterComposer({ pourAnother: (target) => void pourAnother(target), startEdit: () => {} });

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
  const chosenBottle = label?.bottles.find((bottle) => bottle.id === state.bottleId);
  const orig = chosenBottle ? origOf(chosenBottle) : null;

  async function onSave() {
    if (saving) return;
    const mine = ++request.current;
    setSaving(true);
    setNote("");
    setError("");
    try {
      const result = await savePourAction(toSave(current, orig));
      if (mine !== request.current) return; // the composer moved on (unmounted); the controls are frozen while saving
      if (result.ok) {
        setState(blankComposer());
        setLabel(null);
        setOpened(new Set());
        setDateTouched(false);
        setReturned(true);
        setNote(result.note);
        router.replace(journalHref({ sel: result.id }) as Route, { scroll: false });
        router.refresh();
      } else {
        setError(result.error);
        // The tasting is saved: remember it so that Save again updates it, and show it in the history.
        if (result.part === "bottle") {
          set({ savedId: result.savedId });
          router.replace(journalHref({ sel: result.savedId }) as Route, { scroll: false });
          router.refresh();
        }
      }
    } catch {
      if (mine === request.current) setError("Could not save. Check your connection and try again.");
    } finally {
      if (mine === request.current) setSaving(false);
    }
  }

  return (
    <section ref={root} aria-label="Tonight's pour" className={PANEL}>
      <div className="flex items-center justify-between border-b-2 border-foreground pb-1.5">
        <h2 className="font-display text-xl font-semibold">Tonight&rsquo;s pour</h2>
        <button
          type="button" disabled={!state.chosen || saving} aria-busy={saving} title={state.chosen ? undefined : "Choose which bottle first"} onClick={() => void onSave()}
          className="inline-flex h-[34px] items-center justify-center rounded-[8px] border border-foreground bg-foreground px-4 text-[13px] font-semibold text-background disabled:cursor-not-allowed disabled:opacity-35"
        >
          {saving ? "Saving…" : "Save pour"}
        </button>
      </div>
      <p role="status" aria-live="polite" className="empty:hidden pt-1.5 text-[13px] text-muted-foreground">{note}</p>
      <p role="alert" className="empty:hidden pt-1.5 text-[13px] text-destructive">{error}</p>

      {/* Frozen while a save is in flight, so nothing can change between submit and response. */}
      <fieldset disabled={saving} inert={saving} aria-busy={saving} className={cn("relative m-0 min-w-0 border-0 p-0", label && "sm:min-h-[146px] sm:pr-[118px]")}>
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
              {orig ? (
                <>
                  <FillDial state={state} orig={orig} group={label.categoryGroup} today={today} change={change} />
                  {!state.sealed ? (
                    <OpenedTape
                      openedOn={state.openedOn} today={today}
                      onDate={(openedOn) => set({ openedOn, openedTouched: true })}
                      onUnknown={() => set({ openedOn: "", openedTouched: true })}
                      onSeal={() => set(markSealedFields())}
                    />
                  ) : null}
                </>
              ) : null}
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
            {state.wheel ? <FlavorRow wheelId={state.wheel} subject={label.name} tags={state.tags} onChange={(tags) => set({ tags })} /> : null}
            <NotesRow
              notes={state}
              open={opened}
              onOpen={(key) => setOpened((previous) => new Set(previous).add(key))}
              onChange={(key, value) => set({ [key]: value })}
              onFold={(key) => setOpened((previous) => { const next = new Set(previous); next.delete(key); return next; })}
            />
          </>
        ) : null}
      </fieldset>
    </section>
  );
}
