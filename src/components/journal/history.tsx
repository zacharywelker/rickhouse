import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { RatingBar } from "@/components/journal/rating-bar";
import { categoryColorVar } from "@/lib/bottles/category-color";
import type { FieldGroup } from "@/db/schema";
import { variantLabel } from "@/lib/journal/variant";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import type { TastingRow } from "@/lib/tastings";
import { cn } from "@/lib/utils";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-03" to "December 2026" and "Dec 3", read from the string so no time zone can shift the day. */
const monthOf = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const shortDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]!.slice(0, 3)} ${Number(iso.slice(8, 10))}`;

/**
 * The framed bottle thumbnail: the photo when there is one, else the category-colored frame with a bottle shape.
 * CSS from the mock's `.frame` rules (journal-interactive-final.html lines ~127-130).
 */
function Thumb({ row, group }: { row: TastingRow; group: FieldGroup }) {
  return (
    <div
      data-testid="row-thumb"
      aria-hidden="true"
      style={{ "--c": categoryColorVar(group) } as React.CSSProperties}
      className="relative aspect-[3/4] w-9 overflow-hidden rounded-[4px] border border-foreground bg-[var(--c)] shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]"
    >
      {row.thumbPath ? (
        <Image src={`/api/images/${row.thumbPath}`} alt="" width={36} height={48} unoptimized className="size-full object-cover" />
      ) : (
        <>
          <span className="absolute inset-x-0 bottom-0 h-1/5 bg-[color-mix(in_srgb,var(--c)_68%,var(--foreground))]" />
          <svg viewBox="0 0 60 100" className="absolute bottom-[11%] left-1/2 h-[68%] -translate-x-1/2 fill-[color-mix(in_srgb,var(--c)_50%,var(--foreground))]">
            <path d="M24 0h12v9c0 6 4 8 6 14 2 5 2 10 2 16v55a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V39c0-6 0-11 2-16 2-6 6-8 6-14z" />
            <rect x="19" y="46" width="22" height="26" rx="1" className="fill-background opacity-90" />
          </svg>
        </>
      )}
    </div>
  );
}

function Row({ row, group, url, selected }: { row: TastingRow; group: FieldGroup; url: JournalUrl; selected: boolean }) {
  return (
    <li>
      <Link
        href={journalHref({ ...url, sel: row.id }) as Route}
        data-testid="tasting-row"
        aria-current={selected ? "true" : undefined}
        className={cn(
          "relative grid grid-cols-[38px_minmax(0,1fr)_44px] items-center gap-[10px] border-b border-foreground/18 py-[7px] pr-[18px] pl-[22px] hover:bg-foreground/5",
          selected && "bg-foreground/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-foreground",
        )}
      >
        <Thumb row={row} group={group} />
        <div className="min-w-0">
          <div data-testid="row-label" className="truncate text-[13px] font-semibold">{row.name}</div>
          <div className="mt-px truncate text-xs text-muted-foreground">
            <span data-testid="row-date">{shortDate(row.tastedOn)}</span>
            {" · "}
            <span data-testid="row-variant">{variantLabel(row)}</span>
          </div>
        </div>
        <RatingBar value={row.rating === null ? null : Number(row.rating)} size="row" />
      </Link>
    </li>
  );
}

/** The list half of the List + detail layout; month headings only appear while sorted newest first. */
export function History({ rows, groups, url, selectedId }: { rows: TastingRow[]; groups: Map<string, FieldGroup>; url: JournalUrl; selectedId: number | null }) {
  const items: React.ReactNode[] = [];
  let month = "";
  for (const row of rows) {
    const heading = monthOf(row.tastedOn);
    if (url.sort === "new" && heading !== month) {
      month = heading;
      items.push(
        <li key={`m-${heading}`} role="presentation">
          <h3 data-testid="month-heading" className="border-b border-foreground px-[22px] pt-[14px] pb-[5px] text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase">{heading}</h3>
        </li>,
      );
    }
    items.push(<Row key={row.id} row={row} group={groups.get(row.category) ?? "other"} url={url} selected={row.id === selectedId} />);
  }
  return <ul aria-label="Tastings" className="min-w-0">{items}</ul>;
}
