"use client";

import * as React from "react";

const BTN = "border bg-card px-2.5 text-[12px] font-medium leading-none transition-colors h-[26px]";

/**
 * Asks before a tab click drops what was typed. `guard(go)` runs `go` at once when the sheet is clean; when it is dirty it shows the
 * three-way prompt instead: Save and switch (`saveThen(go)` saves through the sheet's own Save, which runs `go` once it has landed and
 * stays put with its errors if it fails), Discard and switch, or Stay.
 */
export function useUnsavedGuard(
  dirty: boolean,
  saveThen: (go: () => void) => void,
  /** Another question in the same three-way shape: its own words, a save button left out (null) when saving is not offered, and what discarding undoes. */
  copy: { message?: string; save?: string | null; discard?: string; onDiscard?: () => void } = {},
) {
  const [pending, setPending] = React.useState<(() => void) | null>(null);
  const keepRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => { if (pending) keepRef.current?.focus(); }, [pending]);
  const guard = (go: () => void) => (dirty ? setPending(() => go) : go());
  const prompt = pending ? (
    <div role="alertdialog" aria-label="Unsaved changes" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-foreground bg-card px-3 py-2 text-[13px]">
      <span>{copy.message ?? "This bottle has changes that are not saved."}</span>
      <span className="flex items-center gap-2">
        {copy.save === null ? null : (
          <button type="button" className={`${BTN} border-foreground hover:bg-foreground hover:text-background`} onClick={() => { const go = pending; setPending(null); saveThen(go); }}>{copy.save ?? "Save and switch"}</button>
        )}
        <button type="button" className={`${BTN} border-destructive text-destructive hover:bg-destructive hover:text-white`} onClick={() => { const go = pending; setPending(null); copy.onDiscard?.(); go(); }}>{copy.discard ?? "Discard and switch"}</button>
        <button ref={keepRef} type="button" className={`${BTN} border-success text-success hover:bg-success hover:text-white`} onClick={() => setPending(null)}>Stay</button>
      </span>
    </div>
  ) : null;
  return { guard, prompt };
}

/** One string for what the slot holds, to tell whether photos were added, removed, hidden, retagged or reordered. */
export const photosKey = (photos: ReadonlyArray<{ id: string; attach: string; hero?: boolean; hidden?: boolean }>) =>
  photos.map((p) => `${p.id}|${p.attach}|${p.hero ? 1 : 0}|${p.hidden ? 1 : 0}`).join(",");

/** The form's values as one string; a number typed as "40" and shown back as "40.00" is the same value, not an edit. */
export const valuesKey = (values: unknown) => JSON.stringify(values, (_, v) => (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v));
