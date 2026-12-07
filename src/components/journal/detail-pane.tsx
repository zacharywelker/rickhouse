"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useLayoutEffect, useRef, useState } from "react";
import { BottleFrame } from "@/components/journal/bottle-frame";
import { ELSEWHERE_SOURCES } from "@/components/journal/elsewhere";
import { useJournalBridge } from "@/components/journal/journal-bridge";
import { Swatch } from "@/components/journal/label-search";
import { TickBadge } from "@/components/journal/tick-badge";
import { RatingBar } from "@/components/journal/rating-bar";
import { FirstPour, Trend, type TrendPour } from "@/components/journal/trend";
import { labelFullName } from "@/lib/journal/label-name";
import { fullDate, shortDate } from "@/lib/journal/dates";
import { flavorWord } from "@/lib/journal/flavors";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import { variantLabel } from "@/lib/journal/variant";
import { provenanceTags } from "@/lib/provenance";
import type { TastingRow } from "@/lib/tastings";
import { cn } from "@/lib/utils";

const PANEL = "rounded-[8px] border border-foreground bg-background shadow-[3px_3px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]";
const SMALL_CAPS = "text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase";
const BUTTON = "inline-flex h-[26px] items-center justify-center whitespace-nowrap rounded-[8px] border border-foreground/35 px-2.5 text-xs font-semibold hover:bg-foreground/7";
/** The buttons sit under the photo once the right column is at least as much taller than the photo as the stack is tall, plus 10px of slack (owner's rule): 26px each, 6px apart, 10px above. */
const stackAt = (buttons: number) => 26 * buttons + 6 * (buttons - 1) + 20;

const ratingOf = (row: TastingRow) => (row.rating === null ? null : Number(row.rating));
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The buttons (Open bottle page when the pour has a bottle, Open label page, Pour another, Edit tasting): stacked under the photo or one row below the card (the mock's `.acts` and `.actrow`, lines 327 and 332). */
function Actions({ row, layout, onPourAnother, onEdit }: { row: TastingRow; layout: "stack" | "row"; onPourAnother: () => void; onEdit: () => void }) {
  const owned = row.bottleId !== null;
  const fit = layout === "stack" ? "w-full" : "min-w-[118px] flex-1";
  return (
    <div data-testid="pane-actions" data-layout={layout} className={layout === "stack" ? "mt-2.5 flex w-[140px] flex-col gap-1.5" : "mt-2.5 mb-1 flex flex-wrap gap-2"}>
      {owned ? (
        <Link href={`/bottles/${row.bottleId}` as Route} className={cn(BUTTON, fit, "border-foreground bg-foreground text-background hover:bg-foreground/90")}>Open bottle page</Link>
      ) : null}
      <Link href={`/expressions/${row.labelId}` as Route} className={cn(BUTTON, fit, owned ? "" : "border-foreground bg-foreground text-background hover:bg-foreground/90")}>Open label page</Link>
      <button type="button" onClick={onPourAnother} title="Open the writing area with this label and bottle chosen" className={cn(BUTTON, fit)}>Pour another</button>
      <button type="button" onClick={onEdit} className={cn(BUTTON, fit)}>Edit tasting</button>
    </div>
  );
}

/**
 * The right-hand pane (the mock's `paneHTML`, journal-interactive-final.html lines 740-751): the label, the selected tasting, ratings by
 * version with variant chips, and the other pours. `labelRows` are all the owner's pours of the label, newest first. Selection lives in
 * the URL; the variant filter is only state here, and the page keys this component by label so it starts at "All" for each one.
 * The first-pour card's Compare button (only with `compareSameCategory`) filters the list to this spirit with this pour chosen.
 */
export function DetailPane({ selected, labelRows, url, compareSameCategory }: {
  selected: TastingRow;
  labelRows: TastingRow[];
  url: JournalUrl;
  /** True when the owner has other pours of this spirit: the first-pour card then offers to start a comparison. */
  compareSameCategory?: boolean;
}) {
  const router = useRouter();
  const bridge = useJournalBridge();
  const [filter, setFilter] = useState("all");
  const [stacked, setStacked] = useState(false);
  const photo = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);

  // The server renders the row placement; this flips to the stack before paint when the text column is the taller one. What is measured
  // (the photo, and the text column on its own) does not depend on where the buttons are, so the flip cannot loop.
  useLayoutEffect(() => {
    const measure = () => {
      if (photo.current && detail.current) setStacked(detail.current.offsetHeight - photo.current.offsetHeight >= stackAt(selected.bottleId === null ? 3 : 4));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (detail.current) observer.observe(detail.current);
    return () => observer.disconnect();
  }, [selected.id, selected.bottleId]);

  const all = [...labelRows].sort((a, b) => a.tastedOn.localeCompare(b.tastedOn) || a.id - b.id);
  const rated: TrendPour[] = all.flatMap((row) => (row.rating === null ? [] : [{ id: row.id, date: row.tastedOn, rating: Number(row.rating), variant: variantLabel(row) }]));
  const ratings = rated.map((pour) => pour.rating);
  const variants = new Map<string, { count: number; ratings: number[] }>();
  for (const row of all) {
    const entry = variants.get(variantLabel(row)) ?? { count: 0, ratings: [] };
    entry.count += 1;
    if (row.rating !== null) entry.ratings.push(Number(row.rating));
    variants.set(variantLabel(row), entry);
  }
  const others = labelRows.filter((row) => row.id !== selected.id && (filter === "all" || variantLabel(row) === filter));

  const select = (id: number) => router.push(journalHref({ ...url, sel: id }) as Route, { scroll: false });
  const owned = selected.bottleId !== null;
  const provenance = owned ? (selected.provenance ? provenanceTags(selected.provenance).join(" · ") : "Standard bottle") : "";
  const place = selected.source === "owned" ? "" : [ELSEWHERE_SOURCES.find((option) => option.value === selected.source)?.label ?? "Elsewhere", selected.tastedAt].filter(Boolean).join(" · ");
  const notes = ([["Nose", selected.nose], ["Palate", selected.palate], ["Finish", selected.finish], ["Overall", selected.overall]] as const).filter(([, text]) => text);
  const actions = (layout: "stack" | "row") => (
    <Actions
      row={selected} layout={layout}
      onPourAnother={() => bridge?.pourAnother({ labelId: selected.labelId, bottleId: selected.bottleId })}
      onEdit={() => bridge?.startEdit({ row: selected, variant: variantLabel(selected) })}
    />
  );

  return (
    <aside data-testid="pane" aria-label="Selected tasting" className={cn(PANEL, "self-start px-[18px] pt-2.5 pb-3.5 lg:sticky lg:top-2.5 lg:max-h-[calc(100vh-24px)] lg:overflow-auto")}>
      <div className="border-b-2 border-foreground pb-1.5">
        <h3 data-testid="pane-heading" className="font-display text-xl leading-tight font-semibold break-words">{labelFullName(selected.brand, selected.name)}</h3>
        <div data-testid="pane-meta" className="mt-0.5 text-xs text-muted-foreground"><Swatch group={selected.fieldGroup} />{selected.categoryName} · {all.length} {all.length === 1 ? "pour" : "pours"}</div>
      </div>

      <div className="mt-3 grid grid-cols-[150px_minmax(0,1fr)] items-start gap-4" data-testid="pane-card">
        <div>
          <div ref={photo} className="w-[140px]"><BottleFrame testId="pane-photo" group={selected.fieldGroup} thumbPath={selected.thumbPath} isCutout={selected.thumbIsCutout} className="w-full" /></div>
          {stacked ? actions("stack") : null}
        </div>
        <div ref={detail} data-testid="pane-selected" className="min-w-0">
          <div data-testid="pane-variant" className="text-[15px] font-semibold">{variantLabel(selected)}</div>
          {provenance || place ? <div data-testid="pane-provenance" className="mb-1.5 text-xs text-muted-foreground">{[provenance, place].filter(Boolean).join(" · ")}</div> : <div className="mb-1.5" />}
          <div className="mb-2 flex items-start justify-between gap-2.5">
            <div data-testid="pane-date" className="text-[13px] text-muted-foreground">{fullDate(selected.tastedOn)}</div>
            <RatingBar value={ratingOf(selected)} size="pane" />
          </div>
          {notes.map(([label, text]) => (
            <div key={label} className="flex items-baseline gap-3 py-0.5 text-[13px]">
              <span className={cn(SMALL_CAPS, "w-[60px] flex-none")}>{label}</span>
              <span className="min-w-0 break-words whitespace-pre-line">{text}</span>
            </div>
          ))}
          {selected.tags.length > 0 ? (
            <div className="flex items-baseline gap-3 py-0.5 text-[13px]">
              <span className={cn(SMALL_CAPS, "w-[60px] flex-none")}>Flavors</span>
              <span data-testid="pane-flavors">
                {selected.tags.map((key) => (
                  <Link
                    key={key} href={journalHref({ ...url, flavor: key.split("/").pop(), page: 1, sel: selected.id }) as Route} title={`Show only tastings with ${flavorWord(key)}`}
                    className="mt-1 mr-[5px] inline-flex h-5 items-center rounded-full border border-foreground/45 px-2 text-[11.5px] hover:bg-foreground/10"
                  >
                    {flavorWord(key)}
                  </Link>
                ))}
              </span>
            </div>
          ) : null}
        </div>
      </div>
      {stacked ? null : actions("row")}

      {all.length === 1 ? (
        <FirstPour
          label={labelFullName(selected.brand, selected.name)} date={selected.tastedOn} rating={ratingOf(selected)}
          compare={compareSameCategory ? { spirit: selected.categoryName, onCompare: () => router.push(journalHref({ ...url, category: selected.categoryName, page: 1, sel: selected.id, cmp: [selected.id], cv: false }) as Route) } : null}
        />
      ) : (
        <>
          <section data-testid="pane-ratings" className="mt-2.5 border-t border-foreground/18 pt-2.5">
            <div className={cn(SMALL_CAPS, "mb-1")}>
              Ratings by version{ratings.length > 0 ? ` · average ${average(ratings).toFixed(1)} · best ${Math.max(...ratings).toFixed(1)}` : ""}
            </div>
            <Trend pours={rated} selectedId={selected.id} variant={filter === "all" ? null : filter} onSelect={select} />
            <div role="group" aria-label="Show pours of" className="mb-2.5 flex flex-wrap gap-1.5">
              {[["all", `All ${all.length}`, "All pours"] as const, ...[...variants].map(([name, entry]) => [
                name, `${name} ${entry.count}${entry.ratings.length > 0 ? ` · ${average(entry.ratings).toFixed(1)}` : ""}`, entry.ratings.length > 0 ? `Average ${average(entry.ratings).toFixed(1)}` : "Not rated",
              ] as const)].map(([value, text, title]) => (
                <button
                  key={value} type="button" data-testid="variant-chip" aria-pressed={filter === value} title={title} onClick={() => setFilter(value)}
                  className={cn("inline-flex h-[25px] items-center border border-foreground/45 bg-foreground/[0.06] px-2 text-[13px] hover:bg-foreground/10", filter === value && "border-foreground bg-foreground font-semibold text-background hover:bg-foreground")}
                >
                  {text}
                </button>
              ))}
            </div>
          </section>
          <section data-testid="pane-others" className="border-t border-foreground/18 pt-2.5">
            <div className={cn(SMALL_CAPS, "mb-1")}>Other pours{filter === "all" ? "" : ` · ${filter}`}</div>
            {others.length === 0 ? <p className="text-xs text-muted-foreground">No other pours match.</p> : <ul aria-label="Other pours">{others.map((row) => (
              <li key={row.id} className="group/pick"><Link
                href={journalHref({ ...url, sel: row.id }) as Route} scroll={false} data-testid="other-pour"
                className="grid grid-cols-[19px_54px_104px_minmax(0,1fr)_78px] items-center gap-2.5 border-b border-foreground/18 px-1 py-[5px] text-[13px] hover:bg-foreground/[0.06]"
              >
                <TickBadge id={row.id} date={shortDate(row.tastedOn)} url={url} />
                <span className="truncate text-xs whitespace-nowrap text-muted-foreground">{shortDate(row.tastedOn)}</span>
                <span className="truncate text-xs whitespace-nowrap text-muted-foreground">{variantLabel(row)}</span>
                <span className="truncate whitespace-nowrap">{row.overall || row.nose || row.palate || ""}</span>
                <span className="justify-self-end"><RatingBar value={ratingOf(row)} size="mini" /></span>
              </Link></li>
            ))}</ul>}
          </section>
        </>
      )}
    </aside>
  );
}
