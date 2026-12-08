import type { TastingSource } from "@/db/schema";
import type { JournalSave } from "@/lib/journal/save";
import { clampPct } from "@/lib/bottles/geometry";
import type { PickBottle } from "@/lib/nav-search/journal-pick";
import type { WheelId } from "@/lib/tasting-wheels";

export const NOTE_KEYS = ["nose", "palate", "finish", "overall"] as const;
export type NoteKey = (typeof NOTE_KEYS)[number];

/**
 * The writing area's state, the mockup's `C` object. `bottleId` null means a pour from elsewhere, so `chosen` says whether a
 * bottle or Elsewhere has been picked at all (Save waits for it). `fillPct`, `sealed` and `openedOn` are the fill dial and opened
 * tape's working values; the flags say what the person actually changed, so only that is written on Save. `savedId` is the tasting
 * a failed bottle step already saved: Save again updates it instead of adding another.
 */
export type ComposerState = {
  labelId: number | null;
  labelName: string;
  bottleId: number | null;
  chosen: boolean;
  source: TastingSource;
  place: string;
  date: string;
  rating: number | null;
  tags: string[];
  /** The chosen label's flavor wheel (null: none, so no Flavors row); it belongs to the label. */
  wheel: WheelId | null;
  nose: string;
  palate: string;
  finish: string;
  overall: string;
  fillPct: number;
  sealed: boolean;
  openedOn: string;
  fillTouched: boolean;
  openedTouched: boolean;
  sealedMark: boolean;
  finished: boolean;
  savedId: number | null;
  /** The tasting being edited (the writing area is in edit mode), or null for a new pour. */
  editId: number | null;
};

/** The bottle as the picker returned it: what "changed" is measured against. */
export type BottleOrig = { fillPct: number; sealed: boolean; dateOpened: string };

/** A bottle that is not open, is full and has no opened date reads as sealed (the picker has no separate sealed flag). */
export const origOf = (bottle: PickBottle): BottleOrig => ({
  fillPct: bottle.fillPct, sealed: !bottle.isOpen && bottle.fillPct >= 100 && !bottle.dateOpened, dateOpened: bottle.dateOpened ?? "",
});

/** The bottle fields of a freshly chosen bottle: untouched. */
export const bottleFields = (orig: BottleOrig): Partial<ComposerState> => ({
  fillPct: orig.fillPct, sealed: orig.sealed, openedOn: orig.dateOpened, fillTouched: false, openedTouched: false, sealedMark: false, finished: false,
});

/** The dial moved to `value`: a sealed bottle opens, and (as in the mock) one with no opened date gets today's. */
export function moveDial(state: ComposerState, orig: BottleOrig, value: number, today: string): Partial<ComposerState> {
  const fillPct = clampPct(value);
  // A bottle that came sealed stays sealed at Full: the shared bottle rules cannot open a bottle at 100 with an unknown date.
  if (orig.sealed && fillPct >= 100) return bottleFields(orig);
  if (fillPct === state.fillPct && !state.sealed) return {};
  return {
    fillPct, sealed: false, fillTouched: true, sealedMark: false, finished: fillPct === 0 ? state.finished : false,
    openedOn: state.sealed && !state.openedTouched ? orig.dateOpened || today : state.openedOn,
  };
}

/** "Mark sealed": back to a sealed, full bottle with no date, until Reset or Save. */
export const markSealedFields = (): Partial<ComposerState> => ({ sealed: true, fillPct: 100, openedOn: "", fillTouched: true, openedTouched: false, sealedMark: true, finished: false });

/** Whether the dial differs from the bottle as picked (what the caption and Reset are for). */
export const dialChanged = (state: ComposerState, orig: BottleOrig) => state.fillTouched && (state.fillPct !== orig.fillPct || state.sealed !== orig.sealed);

/** Only what the person changed, or null: absent keys leave the bottle alone (and `dateOpened: null` is only for "Date unknown"). */
export function bottleChanges(state: ComposerState, orig: BottleOrig): JournalSave["bottle"] {
  if (state.sealedMark && !orig.sealed) return { markSealed: true };
  const bottle: NonNullable<JournalSave["bottle"]> = {};
  if (state.fillTouched && !state.sealed && (state.fillPct !== orig.fillPct || orig.sealed)) bottle.fillPct = state.fillPct;
  if (!state.sealed) {
    if (state.openedOn !== "" && state.openedOn !== orig.dateOpened) bottle.dateOpened = state.openedOn;
    else if (state.openedOn === "" && state.openedTouched && (orig.dateOpened !== "" || orig.sealed)) bottle.dateOpened = null;
    if (state.finished && state.fillPct === 0) bottle.markFinished = true;
  }
  return Object.keys(bottle).length > 0 ? bottle : null;
}

/** The writing area as one save request. `orig` is the chosen bottle, null for Elsewhere. */
export function toSave(state: ComposerState, orig: BottleOrig | null): JournalSave {
  const owned = state.bottleId !== null;
  return {
    editId: state.editId ?? state.savedId, labelId: state.labelId ?? 0, bottleId: state.bottleId, source: owned ? "owned" : state.source,
    tastedAt: owned ? "" : state.place.trim(), tastedOn: state.date, rating: state.rating, tags: state.tags,
    nose: state.nose, palate: state.palate, finish: state.finish, overall: state.overall,
    bottle: owned && orig ? bottleChanges(state, orig) : null,
  };
}

export function blankComposer(date = ""): ComposerState {
  return {
    labelId: null, labelName: "", bottleId: null, chosen: false, source: "bar", place: "", date, rating: null, tags: [], wheel: null,
    nose: "", palate: "", finish: "", overall: "", fillPct: 100, sealed: false, openedOn: "",
    fillTouched: false, openedTouched: false, sealedMark: false, finished: false, savedId: null, editId: null,
  };
}

/** Whether the writing area holds something a new pour or edit would overwrite: a chosen label, a rating, flavors, any text, or a half-saved pour. */
export const hasDraft = (state: ComposerState) =>
  state.labelId !== null || state.rating !== null || state.tags.length > 0 || state.savedId !== null
  || state.place.trim() !== "" || NOTE_KEYS.some((key) => state[key] !== "");

/**
 * Whether anything has been entered beyond choosing the label and bottle (what Cancel pour would throw away, so it asks first): a rating (0 counts),
 * flavors, trimmed note or place text, an explicitly changed date (`dateTouched`; today's default is not), an Elsewhere source other than the default
 * bar, a touched dial or tape, or a half-saved pour.
 */
export const hasEntered = (state: ComposerState, dateTouched = false) =>
  dateTouched || (state.chosen && state.bottleId === null && state.source !== "bar") || state.rating !== null || state.tags.length > 0 || state.savedId !== null || state.place.trim() !== "" || NOTE_KEYS.some((key) => state[key].trim() !== "")
  || state.fillTouched || state.openedTouched || state.sealedMark || state.finished;

/** What the person can change in an edit, as one string: the edit has unsaved changes when this differs from the key it was loaded with. */
export const editKey = (state: ComposerState) => JSON.stringify([
  state.bottleId, state.source, state.place, state.date, state.rating, state.tags, state.nose, state.palate, state.finish, state.overall,
  state.fillPct, state.sealed, state.openedOn, state.fillTouched, state.openedTouched, state.sealedMark, state.finished,
]);
