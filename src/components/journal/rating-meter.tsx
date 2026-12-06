"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { meterKey, meterPoint, ratingColor, snapRating } from "@/lib/journal/rating";

function focusEditor(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

/** Flat meter ported from journal-interactive-final.html, lines 447–475. */
export function RatingMeter({ value, onChange, idPrefix }: {
  value: number | null;
  onChange: (value: number | null) => void;
  idPrefix: string;
}) {
  const rating = value === null ? null : snapRating(value);
  const filled = (rating ?? 0) * 2;
  const color = rating === null ? undefined : ratingColor(rating);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [wave, setWave] = useState({ from: filled, revision: 0 });
  const pointer = useRef<number | null>(null);
  const finished = useRef(false);
  const restoreFocus = useRef(false);

  function change(next: number | null, animate: boolean) {
    if (animate && next !== rating) {
      setWave((previous) => ({ from: filled, revision: previous.revision + 1 }));
    }
    onChange(next);
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > 0) change(meterPoint((event.clientX - rect.left) / rect.width), false);
  }

  function finishEdit(keep: boolean, focusNumber: boolean) {
    if (finished.current) return;
    finished.current = true;
    if (keep) {
      const text = draft.trim();
      const raw = Number.parseFloat(text);
      const next = snapRating(raw);
      if (text === "") change(null, true);
      else if (next === null) setMessage("Enter 0 to 10");
      else {
        change(next, true);
        if (raw > 10) setMessage("10 is the top");
        else if (raw < 0) setMessage("0 is the bottom");
        else if (raw !== next) setMessage(`Rounded to ${next.toFixed(1)}`);
      }
    }
    restoreFocus.current = focusNumber;
    setEditing(false);
  }

  // The number editor is a sibling so it keeps its own semantics: ARIA slider
  // descendants are presentational. The first/root element is the slider.
  return (
    <>
      <div
        id={`${idPrefix}-m`}
        className="journal-rating-meter"
        role="slider"
        tabIndex={0}
        aria-label="Rating"
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={rating ?? undefined}
        aria-valuetext={rating === null ? "Not rated" : `${rating} out of 10`}
        data-dragging={dragging}
        onKeyDown={(event) => {
          const next = meterKey(rating, event.key);
          if (next === undefined) return;
          event.preventDefault();
          change(next, true);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointer.current !== null) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          pointer.current = event.pointerId;
          setDragging(true);
          point(event);
        }}
        onPointerMove={(event) => {
          if (pointer.current === event.pointerId) point(event);
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return;
          point(event);
          pointer.current = null;
          setDragging(false);
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { pointer.current = null; setDragging(false); }}
        onLostPointerCapture={() => { pointer.current = null; setDragging(false); }}
      >
        {Array.from({ length: 20 }, (_, index) => {
          const on = index < filled;
          const pop = wave.revision > 0 && on && index >= wave.from;
          return (
            <i
              key={`${index}-${wave.revision}`}
              aria-hidden="true"
              data-rating-segment=""
              data-filled={on}
              className={pop ? "journal-rating-segment pop" : "journal-rating-segment"}
              style={{
                backgroundColor: on ? color : undefined,
                "--rating-delay": `${Math.max(0, on ? index - wave.from : wave.from - 1 - index) * 8}ms`,
              } as CSSProperties}
            />
          );
        })}
        <b
          aria-hidden="true"
          data-rating-handle=""
          className="journal-rating-handle"
          style={{ display: rating === null ? "none" : "block", left: `${(rating ?? 0) * 10}%`, backgroundColor: color }}
        />
      </div>
      {editing ? (
        <input
          id={`${idPrefix}-input`}
          ref={focusEditor}
          className="journal-rating-input"
          type="text"
          inputMode="decimal"
          aria-label="Rating, 0 to 10"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            finishEdit(event.key === "Enter", true);
          }}
          onBlur={() => finishEdit(true, false)}
        />
      ) : (
        <button
          id={`${idPrefix}-rd`}
          ref={(button) => {
            if (button && restoreFocus.current) {
              restoreFocus.current = false;
              button.focus();
            }
          }}
          className="journal-rating-number"
          type="button"
          aria-label="Rating. Click to type a value"
          onClick={() => {
            finished.current = false;
            setMessage("");
            setDraft(rating === null ? "" : rating.toFixed(1));
            setEditing(true);
          }}
        >
          {rating === null ? "—" : rating.toFixed(1)}
        </button>
      )}
      <span id={`${idPrefix}-msg`} className="sr-only" role="status" aria-live="polite" aria-atomic="true">{message}</span>
    </>
  );
}
