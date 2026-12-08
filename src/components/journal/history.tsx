import Link from "next/link";
import type { Route } from "next";
import { TickBadge } from "@/components/journal/tick-badge";
import { RowFlavors } from "@/components/journal/row-flavors";
import { RatingBar } from "@/components/journal/rating-bar";
import { BottleFrame } from "@/components/journal/bottle-frame";
import { labelFullName } from "@/lib/journal/label-name";
import { monthOf, shortDate } from "@/lib/journal/dates";
import { variantLabel } from "@/lib/journal/variant";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import type { TastingRow } from "@/lib/tastings";
import { cn } from "@/lib/utils";

function Row({ row, url, selected }: { row: TastingRow; url: JournalUrl; selected: boolean }) {
  const chosen = url.cmp.includes(row.id);
  const fullName = labelFullName(row.brand, row.name);
  return (
    <li className="group/pick">
      <Link
        href={journalHref({ ...url, sel: row.id }) as Route}
        data-testid="tasting-row"
        aria-current={selected ? "true" : undefined}
        className={cn(
          "relative grid grid-cols-[38px_minmax(0,1fr)_44px] items-center gap-[10px] border-b border-foreground/18 py-[7px] pr-[18px] pl-[22px] hover:bg-foreground/5",
          selected && "bg-foreground/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-foreground",
        )}
      >
        <span className="relative block">
          <BottleFrame testId="row-thumb" group={row.fieldGroup} thumbPath={row.thumbPath} isCutout={row.thumbIsCutout} className={cn("w-9", chosen && "outline-2 outline-offset-2 outline-foreground")} />
          <TickBadge id={row.id} date={shortDate(row.tastedOn)} url={url} className="absolute -top-[7px] -left-[7px] z-[3]" />
        </span>
        <div className="min-w-0">
          <div data-testid="row-label" title={fullName} className="line-clamp-2 text-[13px] leading-[1.25] font-semibold break-words">{fullName}</div>
          <div className="mt-px truncate text-xs text-muted-foreground">
            <span data-testid="row-date">{shortDate(row.tastedOn)}</span>
            {" · "}
            <span data-testid="row-variant">{variantLabel(row)}</span>
          </div>
          <RowFlavors tags={row.tags} url={url} rowId={row.id} />
        </div>
        <RatingBar value={row.rating === null ? null : Number(row.rating)} size="row" />
      </Link>
    </li>
  );
}

/** The list half of the List + detail layout; month headings only appear while sorted newest first. */
export function History({ rows, url, selectedId }: { rows: TastingRow[]; url: JournalUrl; selectedId: number | null }) {
  const items: React.ReactNode[] = [];
  let month = "";
  for (const row of rows) {
    const heading = monthOf(row.tastedOn);
    if (url.sort === "new" && heading !== month) {
      month = heading;
      items.push(
        <li key={`m-${heading}`} role="presentation">
          <h3 data-testid="month-heading" className="border-b border-section-rule px-[22px] pt-[14px] pb-[5px] text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase">{heading}</h3>
        </li>,
      );
    }
    items.push(<Row key={row.id} row={row} url={url} selected={row.id === selectedId} />);
  }
  return <ul aria-label="Tastings" className="min-w-0">{items}</ul>;
}
