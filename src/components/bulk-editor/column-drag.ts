import { dropSlot } from "@/lib/bulk-editor/layout";

/** The sheet shows this while a header is being dragged: which unit, where it would land, and where to draw the drop line (screen pixels). */
export type DragLive = { unit: string; slot: number; lineX: number; top: number; height: number };
export type DragSpan = { unit: string; left: number; right: number };

/** How far the pointer must move before a press on a header becomes a drag (below it, the press is the header's own click). */
const THRESHOLD = 5;
/** Within this many pixels of the scroll box's left or right edge, the sheet scrolls by `STEP` a frame. */
const EDGE = 40;
const STEP = 12;
/** The pointer must have moved this far from where it pressed before the edges scroll the sheet. */
const TRAVEL = 24;

/**
 * A drag of a column header, by pointer. Listeners live on `window` for the length of the gesture and are always removed:
 * on release, on Escape, on a cancelled pointer and when the window loses focus. Nothing is reported until the pointer has
 * moved `THRESHOLD`; from then on `onLive` reports each move, and the header's click that follows the release is swallowed once.
 * `spansFor` measures the headers of the dragged unit's own area (so an unpinned drag never lands among the pinned).
 */
/** One drag at a time: a second press (another finger, a pen beside the mouse) is ignored while one is running. */
let running = false;

export function startColumnDrag(
  start: { clientX: number; pointerId: number; isPrimary: boolean },
  o: {
    unit: string;
    held: boolean;
    box: HTMLElement;
    spansFor: () => DragSpan[];
    frozenRight: () => number;
    /** The right edge of what the person can see of the sheet: the window's, or the Details pane's while it floats over it. */
    visibleRight: () => number;
    onLive: (state: DragLive | null) => void;
    onDrop: (unit: string, slot: number) => void;
  },
) {
  if (running || !start.isPrimary) return;
  running = true;
  let live = false;
  let last = "";
  let x = start.clientX;
  let slot = -1;
  let from = -1;
  let frame = 0;
  const savedSelect = document.body.style.userSelect;

  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
  };

  const update = () => {
    const spans = o.spansFor();
    from = spans.findIndex((s) => s.unit === o.unit);
    if (from < 0) return;
    // Over the frozen columns an unpinned drag takes the first unpinned slot, whatever has been scrolled under them.
    slot = !o.held && x < o.frozenRight() ? 0 : dropSlot(x, spans, from);
    // Before the unit now at the slot when moving left, after it when moving right, at the unit's own left edge when it stays.
    const at = slot < from ? spans[slot]!.left : slot > from ? spans[slot]!.right : spans[from]!.left;
    // The unit at the slot may be scrolled under the frozen columns or out of view: the line stays in what can be seen.
    const lineX = Math.min(Math.max(at, o.held ? -Infinity : o.frozenRight()), o.visibleRight());
    const frame_ = o.box.getBoundingClientRect();
    // Only a change is reported: each report re-renders the sheet.
    const state: DragLive = { unit: o.unit, slot, lineX, top: frame_.top, height: frame_.height };
    const signature = `${slot}:${lineX}:${state.top}:${state.height}`;
    if (signature === last) return;
    last = signature;
    o.onLive(state);
  };

  const scrollLoop = () => {
    frame = 0;
    if (!live || o.held) return;
    const rect = o.box.getBoundingClientRect();
    const left = Math.max(rect.left, o.frozenRight());
    const right = Math.min(rect.right, o.visibleRight());
    // Not for a nudge: the pointer must have travelled before an edge counts.
    const far = Math.abs(x - start.clientX) > TRAVEL;
    const dx = !far ? 0 : x < left + EDGE ? -STEP : x > right - EDGE ? STEP : 0;
    if (dx !== 0) {
      o.box.scrollLeft += dx;
      update();
    }
    frame = requestAnimationFrame(scrollLoop);
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    x = event.clientX;
    if (!live) {
      if (Math.abs(x - start.clientX) < THRESHOLD) return;
      live = true;
      document.body.style.userSelect = "none";
      window.addEventListener("click", swallow, true);
      // Escape only matters, and only takes the key, once a drag is under way.
      window.addEventListener("keydown", key, true);
      frame = requestAnimationFrame(scrollLoop);
    }
    update();
  };

  const finish = (drop: boolean, ended: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("blur", blurred);
    running = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (live) {
      document.body.style.userSelect = savedSelect;
      // The click that follows a release is the drag's, not a press on the header; a click later than this is the person's.
      // After Escape or a lost focus the pointer may still be down: its release is still the drag's, but if its release goes to
      // another window no click ever comes, so the person's next press ends the suppression too.
      const lift = () => setTimeout(() => window.removeEventListener("click", swallow, true), 50);
      if (ended) lift();
      else {
        const stop = () => {
          window.removeEventListener("pointerup", release, true);
          window.removeEventListener("pointerdown", press, true);
        };
        const release = () => {
          stop();
          lift();
        };
        const press = () => {
          stop();
          window.removeEventListener("click", swallow, true);
        };
        window.addEventListener("pointerup", release, true);
        window.addEventListener("pointerdown", press, true);
      }
      o.onLive(null);
      if (drop && from >= 0 && slot !== from) o.onDrop(o.unit, slot);
    }
    live = false;
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId === start.pointerId) finish(true, true);
  };
  // The browser took the pointer (no release will follow, so no click), or the window lost focus (the release may never reach us).
  const cancel = (event: PointerEvent) => {
    if (event.pointerId === start.pointerId) finish(false, true);
  };
  const blurred = () => finish(false, false);
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    finish(false, false);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", blurred);
}
