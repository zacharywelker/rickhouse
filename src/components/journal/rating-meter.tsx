"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { meterKey, meterPoint, parseRatingInput, ratingColor, snapRating } from "@/lib/journal/rating";

// The segment pop lasts .24s after at most 20 x 8ms of delay; after that the class goes, so nothing can replay it.
const POP_MS = 500;
// The over-range shake runs .3s and the handle's overshoot .4s; the classes go once both are done.
const OVER_MS = 500;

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
  const [wave, setWave] = useState({ from: filled, revision: 0, active: false });
  // Typing past either end: the meter shakes, the handle overshoots and settles, the filled segments flash. `n` alternates the animation's name so a second one replays.
  const [over, setOver] = useState({ n: 0, active: false });
  const announcing = useRef<number | undefined>(undefined);
  const pointer = useRef<number | null>(null);
  const finished = useRef(false);
  const restoreFocus = useRef(false);

  // The pop is for the render where a change landed only; it is cleared once it has played.
  useEffect(() => {
    if (!wave.active) return;
    const timer = window.setTimeout(() => setWave((previous) => ({ ...previous, active: false })), POP_MS);
    return () => window.clearTimeout(timer);
  }, [wave.active, wave.revision]);
  useEffect(() => {
    if (!over.active) return;
    const timer = window.setTimeout(() => setOver((previous) => ({ ...previous, active: false })), OVER_MS);
    return () => window.clearTimeout(timer);
  }, [over.active, over.n]);
  useEffect(() => () => window.clearTimeout(announcing.current), []);

  /** Replace the live-region text: emptied first so the same message is announced again. */
  function announce(text: string) {
    window.clearTimeout(announcing.current);
    setMessage("");
    if (text) announcing.current = window.setTimeout(() => setMessage(text), 60);
  }

  function change(next: number | null, animate: boolean) {
    if (animate && next !== rating) {
      setWave((previous) => ({ from: filled, revision: previous.revision + 1, active: true }));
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
      const input = parseRatingInput(draft);
      if (input.kind === "clear") { change(null, true); announce(""); }
      else if (input.kind === "invalid") announce("Enter 0 to 10");
      else {
        change(input.value, true);
        if (input.note === "top" || input.note === "bottom") setOver((previous) => ({ n: previous.n + 1, active: true }));
        announce(input.note === "top" ? "10 is the top" : input.note === "bottom" ? "0 is the bottom" : input.note === "rounded" ? `Rounded to ${input.value.toFixed(1)}` : "");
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
        className={over.active ? `journal-rating-meter over-${over.n % 2}` : "journal-rating-meter"}
        data-over={over.active}
        role="slider"
        tabIndex={0}
        aria-label="Rating"
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={rating ?? undefined}
        aria-valuetext={rating === null ? "Not rated" : `${rating} out of 10`}
        data-dragging={dragging}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return; // the browser's and the system's, not ours
          const next = meterKey(rating, event.key);
          if (next === undefined) return;
          event.preventDefault();
          announce("");
          change(next, true);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointer.current !== null) return;
          event.preventDefault();
          event.currentTarget.focus();
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            return; // the pointer is already gone (a stale id), so there is no drag to follow
          }
          pointer.current = event.pointerId;
          announce("");
          setWave((previous) => ({ ...previous, active: false }));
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
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            // already released
          }
        }}
        onPointerCancel={() => { pointer.current = null; setDragging(false); }}
        onLostPointerCapture={() => { pointer.current = null; setDragging(false); }}
      >
        {Array.from({ length: 20 }, (_, index) => {
          const on = index < filled;
          const pop = wave.active && on && index >= wave.from;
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
          data-over={over.active ? over.n % 2 : undefined}
          style={{ display: rating === null ? "none" : "block", left: `${(rating ?? 0) * 10}%` }}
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
          aria-label={rating === null ? "Rating not set. Click to type a value" : `Rating ${rating} out of 10. Click to type a value`}
          onClick={() => {
            finished.current = false;
            announce("");
            setDraft(rating === null ? "" : rating.toFixed(1));
            setEditing(true);
          }}
        >
          <span data-rating-value>{rating === null ? "—" : rating.toFixed(1)}</span>
          <span aria-hidden="true" className="text-[0.8em] font-normal text-muted-foreground">{" / 10"}</span>
        </button>
      )}
      <span id={`${idPrefix}-msg`} className="sr-only" role="status" aria-live="polite" aria-atomic="true">{message}</span>
    </>
  );
}
