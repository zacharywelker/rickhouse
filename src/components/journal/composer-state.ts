import type { TastingSource } from "@/db/schema";

export const NOTE_KEYS = ["nose", "palate", "finish", "overall"] as const;
export type NoteKey = (typeof NOTE_KEYS)[number];

/**
 * The writing area's state, the mockup's `C` object. `bottleId` null means a pour from elsewhere, so `chosen` says whether a
 * bottle or Elsewhere has been picked at all (Save waits for it). `fillPct`, `sealed` and `openedOn` are carried for the fill dial
 * and opened tape (Tasks 7 and 8); nothing here reads them yet.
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
  nose: string;
  palate: string;
  finish: string;
  overall: string;
  fillPct: number;
  sealed: boolean;
  openedOn: string;
};

export function blankComposer(date = ""): ComposerState {
  return {
    labelId: null, labelName: "", bottleId: null, chosen: false, source: "bar", place: "", date, rating: null, tags: [],
    nose: "", palate: "", finish: "", overall: "", fillPct: 100, sealed: false, openedOn: "",
  };
}
