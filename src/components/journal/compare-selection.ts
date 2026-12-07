"use client";

import { useEffect } from "react";
import type { JournalUrl } from "@/lib/journal/url";

type Selection = { cmp: number[]; cv: boolean };

/**
 * The choice as the last click left it. The URL prop only catches up after a server round trip, so a second click made before that must start
 * from this, not from the stale prop. Dropped once the URL shows the same choice (or after a few seconds, if the page never does).
 */
let pending: Selection | null = null;
let expiry: ReturnType<typeof setTimeout> | null = null;

const same = (a: Selection, b: Selection) => a.cv === b.cv && a.cmp.length === b.cmp.length && a.cmp.every((id, i) => id === b.cmp[i]);

/** The latest choice: the pending one if a click is still on its way to the URL, else the URL's. */
export function latestSelection(url: JournalUrl): Selection {
  return pending ?? { cmp: url.cmp, cv: url.cv };
}

/** Records a click's result synchronously, before its navigation lands. */
export function recordSelection(next: Selection): void {
  pending = next;
  if (expiry) clearTimeout(expiry);
  expiry = setTimeout(() => { pending = null; }, 3000);
}

/** Call from every component that clicks: lets go of the pending choice once the URL has caught up. */
export function useSettleSelection(url: JournalUrl): void {
  useEffect(() => {
    if (pending && same(pending, { cmp: url.cmp, cv: url.cv })) pending = null;
  }, [url]);
}
