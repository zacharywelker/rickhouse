"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { BottleFrame } from "@/components/journal/bottle-frame";
import { ELSEWHERE_SOURCES } from "@/components/journal/elsewhere";
import { RatingBar } from "@/components/journal/rating-bar";
import { shortDate } from "@/lib/journal/dates";
import { flavorWord } from "@/lib/journal/flavors";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import { variantLabel } from "@/lib/journal/variant";
import type { TastingRow } from "@/lib/tastings";
import { cn } from "@/lib/utils";

const SMALL_CAPS = "text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase";
const BUTTON = "inline-flex h-[26px] items-center justify-center whitespace-nowrap rounded-[8px] border border-foreground/35 px-2.5 text-xs font-semibold hover:bg-foreground/7";
/** Flavor capsules: `.fcs` (mock line 75) with `.sh` filled (239) for flavors in every pour and `.un` dashed (257) for one pour only. */
const CAPSULE = "mt-1 mr-[5px] inline-flex h-5 items-center rounded-full border border-foreground/45 px-2 text-[11.5px]";
const SHARED = "border-foreground bg-foreground font-semibold text-background";
const UNIQUE = "border-dashed";

/** Where the compared pour was tasted, as the pane says it (nothing for a pour from one's own bottle). */
const placeOf = (row: TastingRow) => (row.source === "owned" ? "" : [ELSEWHERE_SOURCES.find((option) => option.value === row.source)?.label ?? "Elsewhere", row.tastedAt].filter(Boolean).join(" · "));

/**
 * Up to four tastings side by side (the mock's `compareFull`, journal-interactive-final.html lines 752-766), read-only: columns stay in the
 * order they were chosen; there is no baseline, no ranking and no "best" mark. `rows` are the owner's pours that still exist.
 */
export function CompareView({ rows, url }: { rows: TastingRow[]; url: JournalUrl }) {
  const router = useRouter();
  const inAll = (key: string) => rows.every((row) => row.tags.includes(key));
  const inOne = (key: string) => rows.filter((row) => row.tags.includes(key)).length === 1;
  const grid = { gridTemplateColumns: `64px repeat(${rows.length}, minmax(0,1fr))` };
  const remove = (id: number) => {
    const cmp = url.cmp.filter((other) => other !== id);
    router.replace(journalHref({ ...url, cmp, cv: cmp.length >= 2 }) as Route, { scroll: false });
  };
  const line = (label: string, cell: (row: TastingRow) => React.ReactNode, key = label) => (
    <div key={key} data-testid="compare-row" className="grid items-start gap-3 border-t border-foreground/18 py-[7px] text-[13px]" style={grid}>
      <span className={cn(SMALL_CAPS, "w-[56px] pt-0.5")}>{label}</span>
      {rows.map((row, index) => <div key={row.id} data-col={index} className="min-w-0 break-words whitespace-pre-line">{cell(row)}</div>)}
    </div>
  );
  const notes = (["Nose", "Palate", "Finish", "Overall"] as const).filter((label) => rows.some((row) => row[label.toLowerCase() as "nose"]));
  const anyFlavors = rows.some((row) => row.tags.length > 0);

  return (
    <section data-testid="compare" aria-label="Comparing tastings" className="pt-2.5 pb-5">
      <div className="mb-1 flex items-center border-b-2 border-foreground pb-1.5">
        <h3 className="font-display text-xl font-semibold">Comparing {rows.length} tastings</h3>
        <Link href={journalHref({ ...url, cv: false }) as Route} className={cn(BUTTON, "ml-auto")}>Back to history</Link>
      </div>

      <div className="grid items-start gap-3 py-[7px] text-[13px]" style={grid}>
        <span className="w-[56px]" />
        {rows.map((row, index) => (
          <div key={row.id} data-testid="compare-column" data-col={index} className="relative min-w-0 pr-[22px]">
            <button
              type="button" aria-label={`Remove ${row.name}, ${shortDate(row.tastedOn)}, from the comparison`} onClick={() => remove(row.id)}
              className="absolute top-0 right-0 cursor-pointer border-0 bg-transparent text-[13px] text-muted-foreground hover:text-foreground"
            >
              {"✕"}
            </button>
            <div className="flex gap-2.5">
              <BottleFrame testId="compare-photo" group={row.fieldGroup} thumbPath={row.thumbPath} size={60} className="w-[60px] flex-none self-start" />
              <div className="min-w-0">
                <Link data-testid="compare-label" href={`/expressions/${row.labelId}` as Route} className="block text-base font-semibold break-words underline-offset-2 hover:underline">{row.name}</Link>
                <div className="text-xs text-muted-foreground">{row.categoryName}</div>
                <div data-testid="compare-variant" className="text-xs text-muted-foreground">{variantLabel(row)}</div>
                <div data-testid="compare-date" className="text-xs text-muted-foreground">{[shortDate(row.tastedOn), placeOf(row)].filter(Boolean).join(" · ")}</div>
              </div>
            </div>
            <div className="mt-2 flex justify-start"><RatingBar value={row.rating === null ? null : Number(row.rating)} size="pane" /></div>
          </div>
        ))}
      </div>

      {notes.map((label) => line(label, (row) => row[label.toLowerCase() as "nose"] || <span className="text-muted-foreground">{"—"}</span>))}
      {anyFlavors ? line("Flavors", (row) => (row.tags.length === 0 ? <span className="text-muted-foreground">{"—"}</span> : row.tags.map((key) => {
        const kind = inAll(key) ? "shared" : inOne(key) ? "unique" : "some";
        return (
          <span key={key} data-testid="compare-flavor" data-kind={kind} className={cn(CAPSULE, kind === "shared" && SHARED, kind === "unique" && UNIQUE)}>
            {kind === "shared" ? <span aria-hidden="true" className="mr-1">{"✓"}</span> : null}
            {flavorWord(key)}
            {kind === "shared" ? <span className="sr-only"> (in every pour)</span> : kind === "unique" ? <span className="sr-only"> (in only one pour)</span> : null}
          </span>
        );
      }))) : null}
      {anyFlavors ? (
        <p className="mt-2 mb-1.5 text-xs text-muted-foreground">
          <span className={cn(CAPSULE, SHARED, "mt-0 mr-1")}>{"✓"} shared</span>Flavors in every pour are marked
          {" · "}<span className={cn(CAPSULE, "mt-0 mr-1")}>outlined</span>in some
          {" · "}<span className={cn(CAPSULE, UNIQUE, "mt-0 mr-1")}>dashed</span>in only one
        </p>
      ) : null}
    </section>
  );
}

/** The floating tray (the mock's `.tray`, line 252, and `drawTray`, line 780): how many are chosen, Compare from two, Clear. */
export function CompareTray({ url }: { url: JournalUrl }) {
  const router = useRouter();
  const count = url.cmp.length;
  if (count === 0) return null;
  return (
    <div data-testid="compare-tray" role="region" aria-label="Comparing" className="fixed bottom-16 left-1/2 z-35 flex -translate-x-1/2 items-center gap-3.5 rounded-[8px] border border-foreground bg-background px-3.5 py-2 text-[13px] shadow-[3px_3px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]">
      <span><b>{count}</b> selected</span>
      <button
        type="button" disabled={count < 2} onClick={() => router.push(journalHref({ ...url, cv: true }) as Route)}
        className={cn(BUTTON, "border-foreground bg-foreground text-background hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-40")}
      >
        Compare
      </button>
      {count < 2 ? <span className="text-xs text-muted-foreground">Tick at least one more</span> : null}
      <button type="button" onClick={() => router.replace(journalHref({ ...url, cmp: [], cv: false }) as Route, { scroll: false })} className="cursor-pointer text-[13px] text-muted-foreground underline">Clear</button>
    </div>
  );
}
