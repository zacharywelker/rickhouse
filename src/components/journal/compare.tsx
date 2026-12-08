"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { BottleFrame } from "@/components/journal/bottle-frame";
import { ELSEWHERE_SOURCES } from "@/components/journal/elsewhere";
import { latestSelection, recordSelection, useSettleSelection } from "@/components/journal/compare-selection";
import { RatingBar } from "@/components/journal/rating-bar";
import { labelFullName } from "@/lib/journal/label-name";
import { shortDate } from "@/lib/journal/dates";
import { flavorWord, sharedFlavorWords } from "@/lib/journal/flavors";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import { variantLabel } from "@/lib/journal/variant";
import type { TastingRow } from "@/lib/tastings";
import { FILLED_CONTROL } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SMALL_CAPS = "text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase";
const BUTTON = "inline-flex h-[26px] items-center justify-center whitespace-nowrap rounded-[8px] border border-foreground/35 px-2.5 text-xs font-semibold hover:bg-foreground/7";
/** Flavor capsules: `.fcs` (mock line 75) with `.sh` filled (239) for flavors in every pour and `.un` dashed (257) for one pour only. */
const CAPSULE = "mt-1 mr-[5px] inline-flex h-5 items-center rounded-full border border-foreground/45 px-2 text-[11.5px]";
/** Wide: a label column then one column per pour (the mock's grid). Under 640px the pours sit two to a row and the field label heads the row. */
const GRID = "grid grid-cols-2 items-start gap-3 sm:[grid-template-columns:64px_repeat(var(--n),minmax(0,1fr))]";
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
  useSettleSelection(url);
  const { shared, wordOf, countOf } = sharedFlavorWords(rows.map((row) => row.tags));
  const remove = (id: number) => {
    const cmp = latestSelection(url).cmp.filter((other) => other !== id);
    const next = { cmp, cv: cmp.length >= 2 };
    recordSelection(next);
    router.replace(journalHref({ ...url, ...next }) as Route, { scroll: false });
  };
  const grid = { "--n": rows.length } as React.CSSProperties;
  const line = (label: string, cell: (row: TastingRow) => React.ReactNode, key = label) => (
    <div key={key} data-testid="compare-row" className={`${GRID} border-t border-foreground/18 py-[7px] text-[13px]`} style={grid}>
      <span className={cn(SMALL_CAPS, "col-span-2 pt-0.5 sm:col-span-1")}>{label}</span>
      {rows.map((row, index) => <div key={row.id} data-col={index} className="min-w-0 break-words whitespace-pre-line"><span className="mb-0.5 block text-[11px] text-muted-foreground sm:hidden">{shortDate(row.tastedOn)}</span>{cell(row)}</div>)}
    </div>
  );
  const notes = (["Nose", "Palate", "Finish", "Overall"] as const).filter((label) => rows.some((row) => row[label.toLowerCase() as "nose"]));
  const anyFlavors = rows.some((row) => row.tags.length > 0);

  return (
    <section data-testid="compare" aria-label="Comparing tastings" className="pt-2.5 pb-5">
      <div className="mb-1 flex items-center border-b-2 border-section-rule pb-1.5">
        <h3 className="font-display text-xl font-semibold">Comparing {rows.length} tastings</h3>
        <Link href={journalHref({ ...url, cv: false }) as Route} className={cn(BUTTON, "ml-auto")}>Back to history</Link>
      </div>

      <div className={`${GRID} py-[7px] text-[13px]`} style={grid}>
        <span className="hidden sm:block" />
        {rows.map((row, index) => (
          <div key={row.id} data-testid="compare-column" data-col={index} className="relative min-w-0 pr-[22px]">
            <button
              type="button" aria-label={`Remove ${labelFullName(row.brand, row.name)}, ${shortDate(row.tastedOn)}, from the comparison`} onClick={() => remove(row.id)}
              className="absolute top-0 right-0 cursor-pointer border-0 bg-transparent text-[13px] text-muted-foreground hover:text-foreground"
            >
              {"✕"}
            </button>
            <div className="flex gap-2.5">
              <BottleFrame testId="compare-photo" group={row.fieldGroup} thumbPath={row.thumbPath} isCutout={row.thumbIsCutout} className="w-[60px] flex-none self-start" />
              <div className="min-w-0">
                <Link data-testid="compare-label" href={`/expressions/${row.labelId}` as Route} className="block text-base font-semibold break-words underline-offset-2 hover:underline">{labelFullName(row.brand, row.name)}</Link>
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
        const word = wordOf(key);
        const kind = shared.has(word) ? "shared" : countOf(word) === 1 ? "unique" : "some";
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
  useSettleSelection(url);
  const count = url.cmp.length;
  if (count === 0) return null;
  return (
    <div data-testid="compare-tray" role="region" aria-label="Comparing" className="fixed bottom-16 left-1/2 z-35 flex -translate-x-1/2 items-center gap-3.5 rounded-[8px] border border-section-rule bg-background px-3.5 py-2 text-[13px] shadow-[3px_3px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]">
      <span role="status" aria-atomic="true"><b>{count}</b> selected</span>
      <button
        type="button" disabled={count < 2} onClick={() => { const next = { cmp: latestSelection(url).cmp, cv: true }; recordSelection(next); router.push(journalHref({ ...url, ...next }) as Route); }}
        className={cn(BUTTON, FILLED_CONTROL, "hover:bg-control/90 disabled:cursor-not-allowed disabled:opacity-40")}
      >
        Compare
      </button>
      {count < 2 ? <span className="text-xs text-muted-foreground">Tick at least one more</span> : null}
      <button type="button" onClick={() => { const next = { cmp: [], cv: false }; recordSelection(next); router.replace(journalHref({ ...url, ...next }) as Route, { scroll: false }); }} className="cursor-pointer text-[13px] text-muted-foreground underline">Clear</button>
    </div>
  );
}
