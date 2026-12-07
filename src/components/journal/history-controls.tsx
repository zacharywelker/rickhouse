"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { journalHref, type JournalUrl } from "@/lib/journal/url";

// Copied from the mock (journal-interactive-final.html): `.bar` (line 64) and `.sbox` input/icon (65), `.bar select` (66), `.fbar` and its select (237).
const selectBox = "border border-foreground/35 bg-transparent text-foreground";
const filterSelect = `${selectBox} ml-1 rounded-md px-1.5 py-0.5`;

/** Search, per-page, sort and filter controls under the History heading; all state lives in the URL. */
export function HistoryControls({ url, categories }: { url: JournalUrl; categories: string[] }) {
  const router = useRouter();
  const [text, setText] = useState(url.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sent = useRef(url.q);

  // Back, forward and Clear filters change the URL's q: show it, unless it is the echo of what typing just sent.
  useEffect(() => {
    if (url.q === sent.current) return;
    sent.current = url.q;
    if (timer.current) clearTimeout(timer.current);
    setText(url.q);
  }, [url.q]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const hrefWith = (change: Partial<JournalUrl>) => journalHref({ ...url, sel: null, page: 1, ...change }) as Route;
  const push = (change: Partial<JournalUrl>) => router.push(hrefWith(change));

  function type(value: string) {
    const q = value.slice(0, 100);
    setText(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const next = q.trim();
      sent.current = next;
      router.replace(hrefWith({ q: next }));
    }, 250);
  }

  const flavorLabel = url.flavor.replace(/-/g, " ");
  const filtered = Boolean(url.q || url.category || url.minRating || url.flavor);

  return (
    <div role="search" aria-label="Filter tastings">
      <div className="mt-[10px] mb-1 flex items-center justify-between gap-4">
        <div className="relative w-[340px] max-w-full">
          <svg className="absolute top-[9px] left-3 text-muted-foreground" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="M11 11l4 4" /></svg>
          <input
            type="text"
            aria-label="Search tastings"
            placeholder="Search tastings: bottle, notes, flavor, place"
            maxLength={100}
            value={text}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape" && text) { e.preventDefault(); type(""); } }}
            className={`${selectBox} min-h-8 w-full rounded-full py-1.5 pr-3 pl-[34px] text-sm`}
          />
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
          <span>Show</span>
          <select aria-label="Per page" value={url.size} onChange={(e) => push({ size: Number(e.target.value) as JournalUrl["size"] })} className={`${selectBox} rounded-lg px-2 py-[3px]`}>
            {[10, 30, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span>per page</span>
        </div>
      </div>
      <div className="mt-[6px] mb-2 flex flex-wrap items-center gap-4 text-[12.5px] text-muted-foreground">
        <label>Sort
          <select value={url.sort} onChange={(e) => push({ sort: e.target.value as JournalUrl["sort"] })} className={filterSelect}>
            <option value="new">Newest</option>
            <option value="high">Highest rated</option>
            <option value="low">Lowest rated</option>
          </select>
        </label>
        <label>Category
          <select value={url.category} onChange={(e) => push({ category: e.target.value })} className={filterSelect}>
            <option value="">All</option>
            {url.category && !categories.includes(url.category) ? <option value={url.category}>{url.category}</option> : null}
            {categories.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label>Rating
          <select value={url.minRating} onChange={(e) => push({ minRating: Number(e.target.value) })} className={filterSelect}>
            <option value={0}>Any</option>
            {[7, 8, 9].map((n) => <option key={n} value={n}>{n} and up</option>)}
          </select>
        </label>
        {url.flavor ? (
          <button type="button" aria-label={`Remove filter: ${flavorLabel}`} onClick={() => push({ flavor: "" })} className="inline-flex h-[26px] items-center rounded-full border border-foreground bg-foreground/10 px-[11px] text-[13px] text-foreground">
            flavor: {flavorLabel} {"×"}
          </button>
        ) : null}
        {filtered ? (
          <button type="button" onClick={() => { if (timer.current) clearTimeout(timer.current); push({ q: "", category: "", minRating: 0, flavor: "" }); }} className="text-[13px] text-muted-foreground underline">Clear filters</button>
        ) : null}
      </div>
    </div>
  );
}
