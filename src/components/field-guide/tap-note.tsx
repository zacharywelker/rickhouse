"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * A value that carries a note. The note opens on hover, keyboard focus or tap
 * and closes on Escape, an outside tap, or leaving. `mark` adds the blue
 * asterisk that says "only this bottle". Children must be plain text: never
 * put interactive content (links, details) inside; place it beside the note.
 */
export function TapNote({ note, children, mark = false }: { note: string; children: ReactNode; mark?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <span
      ref={ref}
      className="fg-note"
      tabIndex={0}
      data-note={note}
      aria-describedby={id}
      aria-label={children == null ? "Only this bottle" : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={() => setOpen(true)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {mark ? <span className="fg-asterisk" aria-hidden="true">*</span> : null}
      <span id={id} role="note" className="fg-note-text" hidden={!open}>{note}</span>
    </span>
  );
}
