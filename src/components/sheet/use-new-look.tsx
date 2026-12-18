"use client";

import * as React from "react";

/**
 * The data-sheet look is how the label and bottle forms are drawn (design: 2026-11-25-data-sheet-forms-design.md). There is no
 * switch for it any more: it is on unless `?look=old` is in the address, or `localStorage["rickhouse.newLook"]` is "0" (both are
 * for the end-to-end suite, which still drives the old forms until they are deleted). `?look=new` wins over the stored value.
 */
const KEY = "rickhouse.newLook";
let override: boolean | null = null;
let readQuery = false;

function stored(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

function snapshot(): boolean {
  if (!readQuery && typeof window !== "undefined") {
    readQuery = true;
    const look = new URLSearchParams(window.location.search).get("look");
    if (look === "new") override = true;
    else if (look === "old") override = false;
  }
  return override ?? stored();
}

/** A page with no old form (the edit page) says so for everything inside it, whatever the stored value or `?look=old` say. */
const Forced = React.createContext(false);
export function SheetLookOnly({ children }: { children: React.ReactNode }) {
  return <Forced.Provider value>{children}</Forced.Provider>;
}

/** While any data-sheet form is mounted, <html> says so, so the popovers, menus and dialogs that render outside the form (in a portal) can be drawn to match (globals.css, `[data-look="new"]`). */
let mounted = 0;
export function useNewLook(): boolean {
  const forced = React.useContext(Forced);
  const on = React.useSyncExternalStore(() => () => {}, snapshot, () => true) || forced;
  React.useEffect(() => {
    if (!on) return;
    mounted += 1;
    document.documentElement.dataset.look = "new";
    return () => {
      mounted -= 1;
      if (mounted === 0) delete document.documentElement.dataset.look;
    };
  }, [on]);
  return on;
}
