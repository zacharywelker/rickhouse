"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import { cn } from "@/lib/utils";

/** Page numbers to show: first, last, and a window around the current page, with null for each gap. */
function pageItems(page: number, pageCount: number): (number | null)[] {
  const wanted = new Set([1, pageCount, page - 1, page, page + 1]);
  const pages = [...wanted].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
  const items: (number | null)[] = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1]! > 1) items.push(null);
    items.push(p);
  });
  return items;
}

const box = "inline-flex h-8 min-w-8 items-center justify-center border border-foreground/35 px-2 text-sm";

export function Pager({ url, page, pageCount, total }: { url: JournalUrl; page: number; pageCount: number; total: number }) {
  const router = useRouter();
  const href = (p: number) => journalHref({ ...url, page: p }) as Route;
  const first = (page - 1) * url.size + 1;
  const last = Math.min(page * url.size, total);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted-foreground">
      <span>{total ? `Showing ${first}–${last} of ${total}` : ""}</span>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2">
          Per page
          <select
            aria-label="Per page"
            value={url.size}
            onChange={(e) => router.push(journalHref({ ...url, size: Number(e.target.value) as JournalUrl["size"], page: 1 }) as Route)}
            className="border border-foreground/35 bg-transparent px-2 py-0.5 text-foreground"
          >
            {[10, 30, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {pageCount > 1 ? (
          <nav aria-label="Pages" className="flex gap-[5px]">
            {page > 1 ? <Link href={href(page - 1)} aria-label="Previous page" className={box}>{"‹"}</Link> : <span aria-hidden className={cn(box, "opacity-35")}>{"‹"}</span>}
            {pageItems(page, pageCount).map((p, i) => p === null
              ? <span key={`gap${i}`} aria-hidden className="inline-flex h-8 items-center px-1">{"…"}</span>
              : <Link key={p} href={href(p)} aria-label={`Page ${p}`} aria-current={p === page ? "page" : undefined} className={cn(box, p === page && "border-foreground bg-foreground text-background")}>{p}</Link>)}
            {page < pageCount ? <Link href={href(page + 1)} aria-label="Next page" className={box}>{"›"}</Link> : <span aria-hidden className={cn(box, "opacity-35")}>{"›"}</span>}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
