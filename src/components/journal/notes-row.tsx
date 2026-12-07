"use client";

import { useEffect, useRef } from "react";
import { ADD_CHIP } from "@/components/sheet/chip-styles";
import { NOTE_KEYS, type NoteKey } from "./composer-state";

const NAMES: Record<NoteKey, string> = { nose: "Nose", palate: "Palate", finish: "Finish", overall: "Overall" };
export const ROW = "flex min-h-10 flex-wrap items-center gap-3 border-t border-foreground/18 py-1.5 first:border-t-0";
export const ROW_LABEL = "w-[76px] flex-none text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase";

/** A note as one line that grows with its text (the mock's `textarea.line`, line 56), and folds back to its chip once emptied. */
function NoteLine({ id, name, value, autoFocus, onChange, onFold }: { id: string; name: string; value: string; autoFocus: boolean; onChange: (value: string) => void; onFold: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [value]);
  useEffect(() => { if (autoFocus) area.current?.focus(); }, [autoFocus]);
  return (
    <div data-testid="note-row" className={ROW}>
      <label htmlFor={id} className={ROW_LABEL}>{name}</label>
      <textarea
        ref={area} id={id} rows={1} value={value} onChange={(event) => onChange(event.target.value)}
        // A moment's grace, as in the mock, so the click that left the box is not lost to the row folding away under it.
        onBlur={(event) => { const node = event.currentTarget; window.setTimeout(() => { if (node.isConnected && node.value.trim() === "") onFold(); }, 180); }}
        className="min-w-[200px] flex-1 resize-none overflow-hidden border-0 border-b border-dotted border-muted-foreground bg-transparent py-0.5 leading-[1.4] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  );
}

/** Four dashed "+" chips, in the fixed order Nose, Palate, Finish, Overall; each opens its own one-line row above them. */
export function NotesRow({ notes, open, onOpen, onChange, onFold }: {
  notes: Record<NoteKey, string>;
  open: ReadonlySet<NoteKey>;
  onOpen: (key: NoteKey) => void;
  onChange: (key: NoteKey, value: string) => void;
  onFold: (key: NoteKey) => void;
}) {
  const shown = (key: NoteKey) => open.has(key) || notes[key] !== "";
  const closed = NOTE_KEYS.filter((key) => !shown(key));
  return (
    <>
      {NOTE_KEYS.filter(shown).map((key) => (
        <NoteLine key={key} id={`pour-${key}`} name={NAMES[key]} value={notes[key]} autoFocus={open.has(key)} onChange={(value) => onChange(key, value)} onFold={() => onFold(key)} />
      ))}
      {closed.length > 0 ? (
        <div className={ROW}>
          <span className={ROW_LABEL}>Notes</span>
          <div data-testid="note-chips" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {closed.map((key) => <button key={key} type="button" onClick={() => onOpen(key)} className={ADD_CHIP}>+ {NAMES[key]}</button>)}
          </div>
        </div>
      ) : null}
    </>
  );
}
