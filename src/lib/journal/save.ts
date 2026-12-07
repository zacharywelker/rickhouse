export type JournalSave = {
  editId: number | null;
  labelId: number;
  bottleId: number | null;
  source: "owned" | "bar" | "bottle_share" | "sample" | "store_pour";
  tastedAt: string;
  tastedOn: string;
  rating: number | null;
  tags: string[];
  nose: string;
  palate: string;
  finish: string;
  overall: string;
  bottle: { fillPct?: number; dateOpened?: string | null; markSealed?: boolean; markFinished?: boolean } | null;
};

export type SaveResult =
  | { ok: true; id: number; note: string }
  | { ok: false; error: string; part: "tasting"; tastingSaved: false }
  /** `savedId` is the tasting that was written, so a second Save can update it instead of adding another. */
  | { ok: false; error: string; part: "bottle"; tastingSaved: true; savedId: number };

/** Only changed fields are sent; sealing takes priority over fill and opened date. */
export function bottlePatch(b: NonNullable<JournalSave["bottle"]>): {
  fillPct?: number;
  dateOpened?: string | null;
  ifOpenedCleared?: "keep_open" | "seal";
} | null {
  if (b.markSealed === true) return { dateOpened: null, ifOpenedCleared: "seal" };
  if (b.fillPct !== undefined && (!Number.isInteger(b.fillPct) || b.fillPct < 0 || b.fillPct > 100)) return null;
  if (b.fillPct === undefined && b.dateOpened === undefined) return null;
  return {
    ...(b.fillPct !== undefined ? { fillPct: b.fillPct } : {}),
    ...(b.dateOpened !== undefined ? { dateOpened: b.dateOpened } : {}),
    ...(b.dateOpened === null ? { ifOpenedCleared: "keep_open" } : {}),
  };
}
