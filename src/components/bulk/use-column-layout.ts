"use client";

import * as React from "react";
import { EMPTY_LAYOUT, parseLayout, viewKey, type Layout } from "@/lib/bulk-editor/layout";
import type { SheetView } from "@/lib/bulk-editor/sheet";

const keyFor = (view: SheetView) => `bulk-editor:layout:${viewKey(view)}`;

/**
 * Which columns are pinned and the order of the rest, remembered in this browser separately for each view (both, labels
 * only, bottles only). Unlike the hidden columns and the widths, which are one setting for the whole sheet. Unavailable
 * storage just means the layout lasts until you leave.
 */
export function useColumnLayout(view: SheetView) {
  const key = keyFor(view);
  const [saved, setSaved] = React.useState<{ key: string; layout: Layout }>({ key, layout: EMPTY_LAYOUT });

  // Read after hydration, and again when the view changes: each view has its own.
  React.useEffect(() => {
    let layout = EMPTY_LAYOUT;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) layout = parseLayout(JSON.parse(raw));
    } catch {
      // Unreadable or unavailable: no layout.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is only readable after hydration
    setSaved((prev) => (prev.key === key && layout === EMPTY_LAYOUT ? prev : { key, layout }));
  }, [key]);

  const setLayout = React.useCallback(
    (next: Layout) => {
      setSaved({ key, layout: next });
      try {
        if (next.order.length === 0 && next.pinned.length === 0) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Not remembered this time.
      }
    },
    [key],
  );

  // Until the saved layout for this view has been read, none (not the previous view's).
  return { layout: saved.key === key ? saved.layout : EMPTY_LAYOUT, setLayout };
}
