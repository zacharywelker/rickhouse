"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { Trend } from "@/components/journal/trend";
import { Button } from "@/components/ui/button";
import { journalHref } from "@/lib/journal/url";
import { fullDate } from "@/lib/journal/dates";
import { flavorWord } from "@/lib/journal/flavors";
import { ratingColor } from "@/lib/journal/rating";
import { defaultPaneScope, LIST_LIMIT, paneModel, type PaneScope, type PaneTasting } from "@/lib/field-guide/pane";
import type { SelectionKind } from "@/lib/field-guide/selection";
import { cn } from "@/lib/utils";

const SMALL_CAPS = "text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase";
const PILL = "inline-flex h-5 items-center rounded-full border border-foreground/45 px-2 text-[11.5px]";

/** "8.7/10" over a flat bar; a whole rating reads "8/10". */
function Score({ value, big }: { value: number; big?: boolean }) {
  return (
    <div data-testid="rating-bar" className={big ? "w-[100px] text-right" : "w-[60px] text-right"}>
      <b className={cn("font-semibold", big ? "text-[26px] leading-none" : "text-sm")}>{`${Number.isInteger(value) ? value : value.toFixed(1)}/10`}</b>
      <div className={cn("relative ml-auto mt-[3px] border border-control-edge", big ? "h-[7px] w-[100px]" : "h-1 w-[60px]")}>
        <i className="absolute inset-y-0 left-0" style={{ width: `${value * 10}%`, background: ratingColor(value) }} />
      </div>
    </div>
  );
}

const Pills = ({ tags }: { tags: string[] }) => (
  <div className="flex flex-wrap gap-1.5">
    {tags.map((tag) => <span key={tag} data-testid="flavor-pill" className={PILL}>{flavorWord(tag)}</span>)}
  </div>
);

/** One tasting's date, rating, notes and flavors. */
function Card({ t, selectedId, extra }: { t: PaneTasting; selectedId: number; extra?: boolean }) {
  return (
<li data-testid={extra ? "journal-picked" : "journal-tasting"} aria-current={t.id === selectedId ? "true" : undefined} className={cn("border-t border-foreground/18 py-2", t.id === selectedId && "bg-foreground/5")}>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[13px] text-muted-foreground">{fullDate(t.tastedOn)}</span>
                  {t.rating !== null ? <Score value={t.rating} /> : null}
                </div>
                {([["Nose", t.nose], ["Palate", t.palate], ["Finish", t.finish], ["Overall", t.overall]] as const).map(([name, text]) =>
                  text ? (
                    <div key={name} className="flex items-baseline gap-3 py-0.5 text-[13px]">
                      <span className={cn(SMALL_CAPS, "w-[60px] flex-none")}>{name}</span>
                      <span className="min-w-0 break-words whitespace-pre-line">{text}</span>
                    </div>
                  ) : null,
                )}
                {t.tags.length > 0 ? <div className="mt-1"><Pills tags={t.tags} /></div> : null}
      {extra ? <Link href={journalHref({ sel: t.id }) as Route} className="mt-1 inline-block text-[13px] underline">Open in the Journal</Link> : null}
</li>
  );
}

/** The bottle page's Journal section: rating, flavors, trend and the latest tastings, with a way into the Journal. */
export function JournalPane({ bottleId, label, selection, tastings, logHref }: {
  bottleId: number;
  label: string;
  selection: SelectionKind | null;
  tastings: PaneTasting[];
  logHref: string | null;
}) {
  const [scope, setScope] = useState<PaneScope>(defaultPaneScope(selection));
  const [picked, setPicked] = useState<number | null>(null);
  const model = paneModel(tastings, bottleId, scope);
  const selectedId = picked ?? model.trend.at(-1)?.id ?? 0;
  const extra = model.latestThree.some((t) => t.id === selectedId) ? undefined : model.trend.find((t) => t.id === selectedId);

  return (
    <section className="fg-ownership" data-testid="journal-pane" aria-labelledby="journal-pane-heading">
      <h2 id="journal-pane-heading">Journal</h2>
      {selection ? (
        <div role="group" aria-label="Tastings shown" className="mb-2 inline-flex">
          {([["label", "Label"], ["bottle", selection]] as const).map(([value, text]) => (
            <button
              key={value} type="button" aria-pressed={scope === value} onClick={() => { setScope(value); setPicked(null); }}
              className={cn("h-[26px] border border-foreground/35 px-2.5 text-xs font-semibold first:rounded-l-[8px] last:rounded-r-[8px] last:border-l-0", scope === value ? "bg-foreground text-background" : "hover:bg-foreground/7")}
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}

      {model.list.length === 0 ? (
        <p className="fg-muted">No tastings yet.</p>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <p className="fg-muted">{model.list.length} {model.list.length === 1 ? "tasting" : "tastings"}{model.average !== null ? " · average" : ""}</p>
            {model.average !== null ? <Score value={model.average} big /> : <span className="text-xs text-muted-foreground">Not rated</span>}
          </div>
          {model.flavors.length > 0 ? <div className="my-2"><Pills tags={model.flavors} /></div> : null}
          <Trend
            pours={model.trend.map((t) => ({ id: t.id, date: t.tastedOn, rating: t.rating!, variant: t.bottleId === bottleId ? "This bottle" : "Other bottle" }))}
            selectedId={selectedId} variant={null} onSelect={setPicked}
          />
          <ul className="m-0 list-none p-0">
            {extra ? <Card t={extra} selectedId={selectedId} extra /> : null}
            {model.latestThree.map((t) => (
              <Card key={t.id} t={t} selectedId={selectedId} />
            ))}
          </ul>
          {model.list.length > LIST_LIMIT ? (
            <Link href={journalHref({ sel: model.list[0]!.id }) as Route} title={label} className="mt-1 inline-block text-[13px] underline">
              See all {model.list.length} tastings in the Journal
            </Link>
          ) : null}
        </>
      )}
      {logHref ? (
        <div className="mt-3">
          <Button variant="outline" size="sm" asChild><Link href={logHref as Route}>Log a tasting</Link></Button>
        </div>
      ) : null}
    </section>
  );
}
