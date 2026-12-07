/** Smooth unless the person asked for less motion. */
export const scrollBehavior = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Bottom edge of a sticky or fixed bar stuck across the top of the viewport (the app nav, should it ever stick), measured, 0 when there is none. */
function stuckTop(): number {
  let bottom = 0;
  for (const header of document.querySelectorAll("header")) {
    const position = getComputedStyle(header).position;
    const box = header.getBoundingClientRect();
    // Only a bar spanning the page at the very top counts: a heading inside a sticky pane is not in the way.
    if ((position === "sticky" || position === "fixed") && box.top <= 1 && box.width >= window.innerWidth * 0.9) bottom = Math.max(bottom, box.bottom);
  }
  return bottom;
}

const MARGIN = 16;

/**
 * Shows `el` whole and moves the page no further than that needs: already inside the visible area (below any sticky header)
 * means no scroll at all. Above it, its top goes just under the header; below it, its bottom goes to the bottom edge; taller
 * than the visible area, its top goes just under the header.
 */
export function revealPanel(el: HTMLElement | null) {
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const top = stuckTop();
  const bottom = window.innerHeight;
  if (rect.top >= top && rect.bottom <= bottom) return;
  const fits = rect.height + 2 * MARGIN <= bottom - top;
  const delta = rect.top < top || !fits ? rect.top - top - MARGIN : rect.bottom - bottom + MARGIN;
  window.scrollTo({ top: window.scrollY + delta, behavior: scrollBehavior() });
}

/**
 * `revealPanel` now and twice more shortly after: when a server action has just answered, Next.js resets the page to the top
 * (unless the page's own top is in view) a moment after the panel has been placed, and the panel has to be put back.
 * Each call does nothing once the panel is whole in view, so the repeats cost nothing then.
 */
export function revealPanelSettled(el: () => HTMLElement | null) {
  revealPanel(el());
  for (const ms of [120, 400]) window.setTimeout(() => revealPanel(el()), ms);
}
