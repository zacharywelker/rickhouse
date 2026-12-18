"use client";

import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { deleteTastingAction, journalLabelAction, savePourAction } from "@/app/(app)/journal/actions";
import { DateChip } from "@/components/sheet/date-chip";
import { isoOf } from "@/components/sheet/calendar";
import { FILLED_CONTROL } from "@/components/ui/button";
import { CHIP, CHIP_LABEL } from "@/components/sheet/chip-styles";
import type { PickBottle, PickLabelWithWheel as PickLabel } from "@/lib/nav-search/journal-pick";
import { shortDate } from "@/lib/journal/dates";
import { labelFullName } from "@/lib/journal/label-name";
import { revealPanel, revealPanelSettled } from "@/lib/journal/reveal";
import { journalHref, parseJournalUrl } from "@/lib/journal/url";
import { unknownTags } from "@/lib/tasting-wheels";
import { cn } from "@/lib/utils";
import { BottleFrame } from "./bottle-frame";
import { BottleMenu, CHIP_BUTTON, Caret } from "./bottle-menu";
import { blankComposer, bottleFields, editKey, hasDraft, hasEntered, markSealedFields, origOf, toSave, type ComposerState, type NoteKey } from "./composer-state";
import { ElsewhereParts } from "./elsewhere";
import { FillDial } from "./fill-dial";
import { FlavorRow } from "./flavor-chip";
import { useRegisterComposer, type EditTarget, type PourTarget } from "./journal-bridge";
import { LabelSearch, Swatch } from "./label-search";
import { NotesRow, ROW, ROW_LABEL } from "./notes-row";
import { OpenedTape } from "./opened-tape";
import { PourTitle } from "./pour-title";
import { RatingMeter } from "./rating-meter";

export type { ComposerState } from "./composer-state";

const noSubscription = () => () => {};
/** The mock's `.btn` (journal-interactive-final.html line 46): 34px, 8px radius, 13px semibold; `.pri` is ink, `.del` is red. */
const BTN = "inline-flex h-[34px] items-center justify-center rounded-[8px] border px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-35";
const BTN_PLAIN = cn(BTN, "border-foreground/35 bg-transparent");
const BTN_PRIMARY = cn(BTN, FILLED_CONTROL);
const BTN_DANGER = cn(BTN, "border-destructive bg-transparent text-destructive");
/** The mock's `.confirm` (line 93): a red-tinted bar with the question and its two buttons. */
const CONFIRM = "my-1.5 flex flex-wrap items-center gap-2.5 rounded-[8px] border border-destructive bg-destructive/10 px-3 py-1.5 text-[13px]";
const PANEL = "rounded-[8px] border border-section-rule bg-background shadow-[3px_3px_0_var(--shadow-offset)] px-[18px] pt-2.5 pb-3.5";

/** What a click on "Pour another" or "Edit tasting" waits on while the writing area holds work the person might want to keep. */
type Pending = { kind: "edit"; target: EditTarget } | { kind: "pour"; target: PourTarget };

/**
 * The writing area ("This morning’s pour" and so on, by the time of day). Save writes the tasting and, when the dial or the tape was used, the bottle (`savePourAction`).
 * The same panel edits a tasting (`state.editId` set, "Editing {label}"): the label is locked, the bottle can change, and Delete asks first.
 * "Pour another" and "Edit tasting" from the pane ask before replacing a draft or an edit with changes.
 */
export function Composer({ initialTarget }: { initialTarget?: PourTarget } = {}) {
  const router = useRouter();
  const params = useSearchParams();
  const [state, setState] = useState<ComposerState>(() => blankComposer());
  const [label, setLabel] = useState<PickLabel | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<NoteKey>>(new Set());
  const [dateTouched, setDateTouched] = useState(false);
  const [returned, setReturned] = useState(false);
  const [saving, setSaving] = useState(false);
  /** `editKey` of the tasting as it was loaded: the edit has unsaved changes when the state's key differs. */
  const [editBase, setEditBase] = useState<string | null>(null);
  /** The tasting's bottle when it is no longer one of the owner's (finished or sold): shown by name, with no dial or tape. */
  const [retired, setRetired] = useState<number | null>(null);
  /** An Edit / Pour another load is out: the writing area is frozen so nothing typed meanwhile can be replaced by the answer. */
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);
  /** The bottle whose "How much is left?" prompt was answered with Done; a different bottle, or a new pour, asks again. */
  const [leftDoneFor, setLeftDoneFor] = useState<number | null>(null);
  const request = useRef(0);
  const loadToken = useRef(0);
  const root = useRef<HTMLElement>(null);
  const pendingFocus = useRef(false);
  useEffect(() => () => { request.current += 1; }, []);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const set = (patch: Partial<ComposerState>) => setState((previous) => ({ ...previous, ...patch }));
  const change = (patch: (previous: ComposerState) => Partial<ComposerState>) => setState((previous) => ({ ...previous, ...patch(previous) }));
  const editing = state.editId !== null;

  // Today in the viewer's own calendar: empty while rendering on the server, so the server's clock never shows through.
  const today = useSyncExternalStore(noSubscription, () => isoOf(new Date()), () => "");
  const current: ComposerState = { ...state, date: dateTouched ? state.date : today };

  // Choosing what is already chosen changes nothing. A half-saved pour keeps its savedId across a bottle change (the next Save moves that tasting
  // to the new bottle instead of adding another); only choosing another label (BOTTLE_RESET) forgets it.
  const chooseBottle = (bottle: PickBottle) => setState((previous) => previous.chosen && previous.bottleId === bottle.id ? previous
    : { ...previous, bottleId: bottle.id, chosen: true, source: "owned", place: "", ...bottleFields(origOf(bottle)) });
  // Elsewhere keeps its source and place only when it was already the choice; from anywhere else it starts as a bar with no place.
  const chooseElsewhere = () => setState((previous) => {
    const already = previous.chosen && previous.bottleId === null;
    if (already) return previous;
    return { ...previous, bottleId: null, chosen: true, source: already ? previous.source : "bar", place: already ? previous.place : "", ...bottleFields({ fillPct: 100, sealed: false, dateOpened: "" }) };
  });
  // What belongs to the bottle or the source; date, rating, notes and tags are what is being written and stay.
  const BOTTLE_RESET = { bottleId: null, chosen: false, source: "bar", place: "", savedId: null, ...bottleFields({ fillPct: 100, sealed: false, dateOpened: "" }) } as const;
  function pick(next: PickLabel) {
    setConfirmCancel(false);
    setLabel(next);
    setReturned(false);
    setNote("");
    setError("");
    pendingFocus.current = next.bottles.length <= 1; // several bottles open their menu, which takes focus itself
    // Flavors belong to the label's wheel: keep those that are still on it (changing label within a family), drop the rest.
    change((previous) => ({ ...BOTTLE_RESET, labelId: next.id, labelName: labelFullName(next.brand, next.name), wheel: next.wheel, tags: next.wheel ? previous.tags.filter((tag) => tag.startsWith(`${next.wheel}/`)) : [] }));
    if (next.bottles.length === 0) chooseElsewhere();
    else if (next.bottles.length === 1) chooseBottle(next.bottles[0]!);
  }
  const changeLabel = () => { setConfirmCancel(false); setLabel(null); setReturned(true); set({ ...BOTTLE_RESET, labelId: null, labelName: "", wheel: null }); };
  /** Back to an empty writing area: no label, no edit, no prompt. */
  const clear = () => {
    setState(blankComposer());
    setLeftDoneFor(null);
    setLabel(null);
    setOpened(new Set());
    setDateTouched(false);
    setEditBase(null);
    setRetired(null);
    setPending(null);
    setConfirmDel(false);
    setConfirmCancel(false);
  };
  const reveal = () => revealPanel(root.current);

  // "Pour another" from the detail pane: an empty writing area with that label and bottle (Elsewhere when it had none), scrolled into view.
  async function pourAnother(target: PourTarget) {
    const mine = ++loadToken.current; // only the last requested load applies
    setLoading(true);
    let next: Awaited<ReturnType<typeof journalLabelAction>>;
    try { next = await journalLabelAction(target.labelId); } catch { if (mine === loadToken.current) { setLoading(false); setError("Could not load that pour. Try again."); } return; }
    if (mine !== loadToken.current) return;
    setLoading(false);
    if (!next) { setError("That label is gone."); return; }
    request.current += 1; // a save that is still out belongs to what was here before
    clear();
    pick(next);
    const bottle = next.bottles.find((candidate) => candidate.id === target.bottleId);
    if (target.bottleId === null) chooseElsewhere();
    else if (bottle) chooseBottle(bottle);
    requestAnimationFrame(() => revealPanelSettled(() => root.current)); // after the new pour has rendered into the panel
  }

  // "Edit tasting" from the detail pane: the tasting's own row fills the writing area, its bottle is the chosen one, and the dial and tape start from that bottle.
  async function startEdit({ row, variant }: EditTarget) {
    const mine = ++loadToken.current;
    setLoading(true);
    let next: Awaited<ReturnType<typeof journalLabelAction>>;
    try { next = await journalLabelAction(row.labelId); } catch { if (mine === loadToken.current) { setLoading(false); setError("Could not load that tasting. Try again."); } return; }
    if (mine !== loadToken.current) return;
    setLoading(false);
    if (!next) { setError("That label is gone."); return; }
    request.current += 1;
    // Flavors belong to the label's wheel (as in pick()): the others could not be saved, so they are left out, and the person is told.
    const off = new Set(unknownTags(next.wheel, row.tags));
    const own = row.bottleId === null ? undefined : next.bottles.find((bottle) => bottle.id === row.bottleId);
    const gone = row.bottleId !== null && own === undefined;
    const elsewhere = row.bottleId === null;
    const loaded: ComposerState = {
      ...blankComposer(row.tastedOn),
      labelId: next.id, labelName: labelFullName(next.brand, next.name), wheel: next.wheel, editId: row.id, bottleId: row.bottleId, chosen: true,
      // A pour with no bottle that was stored as "owned" (its bottle was deleted) is edited as a bar pour.
      source: elsewhere ? (row.source === "owned" ? "bar" : row.source) : "owned",
      place: elsewhere ? row.tastedAt ?? "" : "",
      rating: row.rating === null ? null : Number(row.rating), tags: row.tags.filter((tag) => !off.has(tag)),
      nose: row.nose ?? "", palate: row.palate ?? "", finish: row.finish ?? "", overall: row.overall ?? "",
      ...bottleFields(own ? origOf(own) : { fillPct: 100, sealed: false, dateOpened: "" }),
    };
    setLabel(gone ? { ...next, bottles: [...next.bottles, { id: row.bottleId!, variant, fillPct: row.fillPct ?? 100, isOpen: row.bottleIsOpen ?? false, dateOpened: row.dateOpened, thumbPath: null, thumbIsCutout: null }] } : next);
    setState(loaded);
    setEditBase(editKey(loaded));
    setRetired(gone ? row.bottleId : null);
    setOpened(new Set());
    setDateTouched(true);
    setReturned(false);
    setPending(null);
    setConfirmDel(false);
    setNote(off.size > 0 ? "Some flavors from this tasting are not on this label's flavor list and were left out." : "");
    setError("");
    pendingFocus.current = true;
    setFocusNonce((nonce) => nonce + 1);
  }

  // Either button first asks when something would be lost: a draft, or an edit with changes. The same edit again just shows it.
  function ask(next: Pending) {
    if (saving) { setNote("Finishing the save…"); return; } // the click is not queued: ask again once it is done
    if (next.kind === "edit" && next.target.row.id === state.editId) { reveal(); return; }
    const dirty = editing ? editKey(state) !== editBase : hasDraft(state);
    if (!dirty) { void (next.kind === "edit" ? startEdit(next.target) : pourAnother(next.target)); return; }
    setConfirmDel(false);
    setConfirmCancel(false);
    setPending(next);
    reveal();
  }
  function proceed() {
    if (saving) return;
    const next = pending;
    setPending(null);
    if (next) void (next.kind === "edit" ? startEdit(next.target) : pourAnother(next.target));
  }
  // `?pour=` (the bottle page's Log a tasting): read once, when the writing area first appears.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the load starts once on mount; nothing to render it from
    if (initialTarget) void pourAnother(initialTarget);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useRegisterComposer({ pourAnother: (target) => ask({ kind: "pour", target }), startEdit: (target) => ask({ kind: "edit", target }) });

  // The search box is gone once a label is chosen; hand focus to the next control: the bottle chip, else the source chip, else the date.
  useEffect(() => {
    if (!label || !pendingFocus.current) return;
    pendingFocus.current = false;
    root.current?.querySelector<HTMLElement>('[data-testid="bottle-chip"], [data-testid="source-chip"], #pour-date')?.focus({ preventScroll: true });
    if (editing) revealPanelSettled(() => root.current);
  }, [label, focusNonce, editing]);

  const elsewhere = state.chosen && state.bottleId === null;
  const owned = (label?.bottles.length ?? 0) > 0;
  const chosenBottle = label?.bottles.find((bottle) => bottle.id === state.bottleId);
  // The chosen bottle's photo, else the label's; the cutout flag goes with the photo.
  const slotPhoto = state.chosen && chosenBottle?.thumbPath ? chosenBottle : label;
  const orig = chosenBottle && chosenBottle.id !== retired ? origOf(chosenBottle) : null;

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
        const url = parseJournalUrl(new URLSearchParams(params?.toString() ?? ""));
        clear();
        setReturned(true);
        setNote(result.note);
        // A new pour shows at the top of the unfiltered history; an edited one stays where it is, with the filters as they were.
        router.replace(journalHref(editing ? { ...url, sel: result.id } : { sel: result.id }) as Route, { scroll: false });
        router.refresh();
      } else {
        setError(result.error);
        // The tasting is saved: remember it so that Save again updates it, and show it in the history.
        if (result.part === "bottle") {
          set({ savedId: result.savedId });
          router.replace(journalHref({ ...(editing ? parseJournalUrl(new URLSearchParams(params?.toString() ?? "")) : {}), sel: result.savedId }) as Route, { scroll: false });
          router.refresh();
        }
      }
    } catch {
      if (mine === request.current) setError("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    const id = state.editId;
    if (saving || id === null) return;
    const mine = ++request.current;
    setSaving(true);
    setNote("");
    setError("");
    try {
      const result = await deleteTastingAction(id);
      if (mine !== request.current) return;
      if (result.ok) {
        const url = parseJournalUrl(new URLSearchParams(params?.toString() ?? ""));
        clear();
        setReturned(true);
        setNote("Tasting deleted.");
        // The history shows the nearest page that still exists; a selection that was this tasting falls to the first row.
        router.replace(journalHref({ ...url, sel: url.sel === id ? null : url.sel }) as Route, { scroll: false });
        router.refresh();
      } else {
        setConfirmDel(false);
        setError(result.error);
      }
    } catch {
      if (mine === request.current) { setConfirmDel(false); setError("Could not delete. Check your connection and try again."); }
    } finally {
      setSaving(false);
    }
  }

  const cancelEdit = () => { request.current += 1; loadToken.current += 1; setLoading(false); clear(); setReturned(true); setNote("Edit cancelled."); setError(""); };
  /** Cancel pour on a new pour: nothing entered beyond the choice resets at once; otherwise it asks first. */
  const cancelPour = (confirmed: boolean) => {
    if (saving || loading) return;
    if (!confirmed && hasEntered(state, dateTouched)) { setPending(null); setConfirmCancel(true); return; }
    request.current += 1; loadToken.current += 1;
    clear(); setReturned(true); setNote("Pour cancelled."); setError("");
  };
  /** Keep writing: the bar goes, and focus returns to the button that opened it. */
  const keepWriting = () => { setConfirmCancel(false); requestAnimationFrame(() => document.getElementById("cancel-pour")?.focus({ preventScroll: true })); };
  const asking = pending
    ? editing
      ? { text: "You have unsaved changes to the tasting you are editing.", keep: "Keep editing", go: pending.kind === "edit" ? "Discard and edit this one" : "Discard and pour another" }
      : { text: "Your pour has an unsaved draft.", keep: "Keep my draft", go: pending.kind === "edit" ? "Discard it and edit" : "Discard it and pour another" }
    : null;
  /** Escape on one of the bars means its safe choice (the mock's alertdialogs have none; this is the owner's rule). */
  const escapeTo = (done: () => void) => (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); done(); }
  };

  return (
    <section ref={root} aria-labelledby="composer-heading" className={cn(PANEL, "scroll-mt-4 [--sheet-control-edge:var(--foreground)]")}>
      <div className="flex flex-wrap items-center gap-y-1 border-b-2 border-section-rule pb-1.5">
        <h2 id="composer-heading" className="font-display text-xl font-semibold">{editing ? `Editing ${state.labelName}` : <PourTitle />}</h2>
        {editing ? (
          <>
            <span data-testid="edit-date" className="mr-auto ml-3 text-xs text-muted-foreground">{current.date ? shortDate(current.date) : ""}</span>
            <button type="button" disabled={saving || loading} onClick={() => { setPending(null); setConfirmDel(true); }} className={cn(BTN_DANGER, "mr-2")}>Delete tasting</button>
            <button type="button" disabled={saving} onClick={cancelEdit} className={BTN_PLAIN}>Cancel</button>
            <button type="button" disabled={!state.chosen || saving || loading} aria-busy={saving} onClick={() => void onSave()} className={cn(BTN_PRIMARY, "ml-2")}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </>
        ) : (
          <>
            {state.labelId !== null ? <button type="button" id="cancel-pour" disabled={saving || loading} onClick={() => cancelPour(false)} className={cn(BTN_PLAIN, "ml-auto mr-2")}>Cancel pour</button> : null}
          <button
            type="button" disabled={!state.chosen || saving || loading} aria-busy={saving} title={state.chosen ? undefined : "Choose which bottle first"} onClick={() => void onSave()}
            className={cn(BTN_PRIMARY, state.labelId === null && "ml-auto")}
          >
            {saving ? "Saving…" : "Save pour"}
          </button>
          </>
        )}
      </div>
      {asking ? (
        <div role="alertdialog" aria-label="Unsaved changes" onKeyDown={escapeTo(() => setPending(null))} className={CONFIRM}>
          {asking.text}
          <button type="button" autoFocus disabled={saving} onClick={() => setPending(null)} className={BTN_PLAIN}>{asking.keep}</button>
          <button type="button" disabled={saving} onClick={proceed} className={BTN_PRIMARY}>{asking.go}</button>
        </div>
      ) : null}
      {!editing && confirmCancel ? (
        <div role="alertdialog" aria-label="Discard this pour" onKeyDown={escapeTo(() => keepWriting())} className={CONFIRM}>
          {state.savedId !== null ? "Discard what is still on screen? Your pour was already saved." : "Discard this pour? What you have entered will be lost."}
          <button type="button" disabled={saving} onClick={() => cancelPour(true)} className={BTN_DANGER}>{state.savedId !== null ? "Discard" : "Discard pour"}</button>
          <button type="button" autoFocus onClick={() => keepWriting()} className={BTN_PLAIN}>Keep writing</button>
        </div>
      ) : null}
      {editing && confirmDel ? (
        <div role="alertdialog" aria-label="Delete this tasting" onKeyDown={escapeTo(() => setConfirmDel(false))} className={CONFIRM}>
          Delete this tasting? This can&apos;t be undone.
          <button type="button" disabled={saving} onClick={() => void onDelete()} className={BTN_DANGER}>Delete</button>
          <button type="button" autoFocus onClick={() => setConfirmDel(false)} className={BTN_PLAIN}>Keep it</button>
        </div>
      ) : null}
      <p role="status" aria-live="polite" className="empty:hidden pt-1.5 text-[13px] text-muted-foreground">{note}</p>
      <p role="alert" className="empty:hidden pt-1.5 text-[13px] text-destructive">{error}</p>

      {/* Frozen while a save is in flight, so nothing can change between submit and response. */}
      <fieldset disabled={saving || loading} inert={saving || loading} aria-busy={saving || loading} className={cn("relative m-0 min-w-0 border-0 p-0", label && "sm:min-h-[146px] sm:pr-[118px]")}>
        {label ? <div className="absolute top-2 right-0 hidden w-[100px] sm:block"><BottleFrame testId="bottle-slot" group={label.categoryGroup} thumbPath={slotPhoto?.thumbPath ?? null} isCutout={slotPhoto?.thumbIsCutout ?? null} className="w-full" /></div> : null}
        <div className={ROW}>
          <span className={ROW_LABEL}>Bottle</span>
          {label ? (
            <>
              {editing ? (
                // An existing tasting keeps its label: the same chip, but not a control (the mock's `lchip` does nothing while editing).
                <span data-testid="label-chip" className={CHIP}>
                  <span className={CHIP_LABEL}><Swatch group={label.categoryGroup} />{label.categoryName}</span>
                  <b className="min-w-0 font-semibold">{labelFullName(label.brand, label.name)}</b>
                </span>
              ) : (
                <button type="button" onClick={changeLabel} title="Change label" aria-label={`${labelFullName(label.brand, label.name)}, ${label.categoryName}. Change label`} className={CHIP_BUTTON}>
                  <span className={CHIP_LABEL}><Swatch group={label.categoryGroup} />{label.categoryName}</span>
                  <b className="min-w-0 font-semibold">{labelFullName(label.brand, label.name)}</b>
                  <Caret />
                </button>
              )}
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
                  {!editing && !state.fillTouched && leftDoneFor !== state.bottleId ? (
                    <span role="status" className="inline-flex items-center gap-2 text-[12.5px]">
                      How much is left?
                      <button type="button" onClick={() => setLeftDoneFor(state.bottleId)} className="text-[11px] underline underline-offset-2 hover:text-foreground">Done</button>
                    </span>
                  ) : null}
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
              <span data-testid="rating-chip" className={cn(CHIP, "gap-2")}>
                <span className={CHIP_LABEL}>Rating</span>
                <RatingMeter idPrefix="pour" value={state.rating} onChange={(rating) => set({ rating })} />
              </span>
            </div>
            {state.wheel ? <FlavorRow wheelId={state.wheel} subject={labelFullName(label.brand, label.name)} tags={state.tags} onChange={(tags) => set({ tags })} /> : null}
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
