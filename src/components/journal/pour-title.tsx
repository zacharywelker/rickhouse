"use client";

import { useSyncExternalStore } from "react";
import { NEUTRAL_POUR_TITLE, pourTitle } from "@/lib/journal/pour-title";

function subscribe(onChange: () => void) {
  const tick = window.setInterval(onChange, 60_000);
  window.addEventListener("focus", onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => { window.clearInterval(tick); window.removeEventListener("focus", onChange); document.removeEventListener("visibilitychange", onChange); };
}

/** The writing area's heading text: neutral on the server and in the first client render, then the viewer's own time of day. Its own component, so a new minute never re-renders the composer. */
export function PourTitle() {
  const title = useSyncExternalStore(subscribe, () => pourTitle(new Date()), () => NEUTRAL_POUR_TITLE);
  return <>{title}</>;
}
