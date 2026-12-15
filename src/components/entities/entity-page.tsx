import Link from "next/link";
import type { Route } from "next";
import { BottleGallery } from "@/components/bottles/bottle-gallery";
import { BottleTable } from "@/components/bottles/bottle-table";
import { GridPagination } from "@/components/bottles/grid-pagination";
import { Badge } from "@/components/ui/badge";
import { StatStrip } from "@/components/ui/stat-strip";
import { requireSession } from "@/lib/auth";
import { getCurrency } from "@/lib/preferences";
import { parseFilters, type BottleFilters } from "@/lib/bottles/filters";
import { queryBottles, summariseBottles } from "@/lib/bottles/grid";
import { formatMoney, formatNumeric } from "@/lib/utils";

/** A section heading as on the Add bottle sheet: the serif, with a 2px ink rule beneath. */
function SheetHeading({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="-mb-2 border-b-2 border-foreground pb-1 font-display text-lg font-semibold">
      {children}
    </h2>
  );
}

export type EntityMeta = { label: string; value: React.ReactNode };

/**
 * The shape every entity page shares: what this thing is, what it adds up to,
 * and every bottle connected to it.
 *
 * The bottle list is the same query the collection grid uses, given a preset
 * filter — so a distillery's page inherits sorting, paging and the gallery
 * toggle without reimplementing any of it, and "every blend it contributed to"
 * is true here for the same reason it is true there.
 */
export async function EntityPage({
  kind,
  name,
  badges,
  actions,
  extra,
  meta,
  notes,
  alsoKnownAs,
  preset,
  searchParams,
  emptyMessage,
}: {
  kind: string;
  name: string;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  /** Anything that belongs under the title and badges, such as links to related entities. */
  extra?: React.ReactNode;
  meta?: EntityMeta[];
  notes?: string | null;
  /** Older names, already with their years, shown under the title. */
  alsoKnownAs?: string[];
  /** The filter that defines "connected to this thing". */
  preset: Partial<BottleFilters>;
  searchParams: Record<string, string | string[] | undefined>;
  emptyMessage: string;
}) {
  // The URL still drives sorting, paging and the view toggle; the preset is
  // merged over the top so it cannot be filtered away.
  const filters: BottleFilters = { ...parseFilters(searchParams), ...preset };
  const user = await requireSession();
  const currency = await getCurrency();

  const [{ rows, total, pageCount, page }, summary] = await Promise.all([
    queryBottles(filters, user.id),
    summariseBottles(filters, user.id),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="page-title">{kind}</p>
            <h1 className="mt-1 font-display text-3xl font-semibold">
              <span className="text-accent">{name}</span>
            </h1>
            {badges ? <div className="mt-2 flex flex-wrap items-center gap-2">{badges}</div> : null}
          </div>
          {actions}
        </div>
        {extra}
      </div>

      {meta && meta.length > 0 ? (
        <section aria-labelledby="entity-details">
          <SheetHeading id="entity-details">Details</SheetHeading>
          <dl className="m-0">
            {meta.map((item) => (
              <div
                key={item.label}
                // The data sheet's row (src/components/sheet/sheet-row.tsx): a 10px small-caps label, the value beside it, a hairline under.
                className="grid items-start gap-x-2.5 border-b border-border py-1.5 sm:grid-cols-[104px_minmax(0,1fr)]"
              >
                <dt className="pt-[7px] text-[10px] uppercase leading-[1.35] tracking-[0.06em] text-muted-foreground">{item.label}</dt>
                <dd className="m-0 pt-[5px] text-[13px] font-semibold">{item.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {alsoKnownAs && alsoKnownAs.length > 0 ? (
        <p className="max-w-3xl text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Also known as</span> {alsoKnownAs.join(" · ")}
        </p>
      ) : null}
      {notes ? <p className="max-w-3xl text-sm text-muted-foreground">{notes}</p> : null}

      <StatStrip
        items={[
          { label: "Bottles", value: summary.count },
          { label: "Total spend", value: formatMoney(summary.spend, currency) },
          { label: "Average proof", value: formatNumeric(summary.avgProof) },
          {
            label: "Average rating",
            value: summary.avgRating ? `${Number(summary.avgRating)}/10` : "—",
          },
        ]}
      />

      <SheetHeading>Bottles</SheetHeading>
      {rows.length === 0 ? (
        <div className="border border-dashed border-border p-10 text-center">
          <p className="text-lg">Nothing here yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{emptyMessage}</p>
        </div>
      ) : filters.view === "gallery" ? (
        <BottleGallery rows={rows} />
      ) : (
        <BottleTable rows={rows} filters={filters} />
      )}

      {rows.length > 0 ? <GridPagination filters={filters} page={page} pageCount={pageCount} total={total} /> : null}
    </div>
  );
}

export function EntityChip({ href, children }: { href: Route; children: React.ReactNode }) {
  return (
    <Link href={href}>
      <Badge className="border-border bg-muted text-foreground transition-colors hover:border-primary/50 hover:text-primary">
        {children}
      </Badge>
    </Link>
  );
}
