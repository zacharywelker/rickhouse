import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LabelListFilters } from "@/components/expressions/label-list-filters";
import { LabelListPager } from "@/components/expressions/label-list-pager";
import { LabelListRail } from "@/components/expressions/label-list-rail";
import { LabelListTable } from "@/components/expressions/label-list-table";
import { labelFacets, queryLabelList } from "@/lib/expressions/list-queries";
import { parseListState } from "@/lib/expressions/list-types";
import { styleFacets } from "@/lib/mashbill-styles/filter-query";
import { requireSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Labels" };
export const dynamic = "force-dynamic";

export default async function ExpressionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSession();
  const state = parseListState(await searchParams);
  const [list, facets, styles] = await Promise.all([queryLabelList(state, user.id), labelFacets(user.id), styleFacets(user.id)]);
  const filtered = state.q !== null || state.brandIds.length > 0 || state.categoryIds.length > 0 || state.styles.length > 0 || state.incomplete !== null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="page-title">Labels</h1>
          <p className="mt-1 text-sm text-muted-foreground">{`${list.total} ${list.total === 1 ? "label" : "labels"}.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/bulk-editor">Bulk editor</Link>
          </Button>
          <Button asChild>
            <Link href="/expressions/new">New Label</Link>
          </Button>
        </div>
      </div>

      <LabelListFilters state={state} categories={facets.categories} brands={facets.brands} styles={styles} gapCounts={list.gapCounts} gapAny={list.gapAny} total={list.total} />

      {list.rows.length === 0 ? (
        <div className="border border-dashed border-border p-10 text-center">
          <p className="text-lg">{filtered ? "Nothing matches those filters" : "No labels yet"}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {filtered
              ? "Loosen a filter, or clear them all and start again."
              : "Start with the product — brand, mashbill, proof — then add the bottle you actually own."}
          </p>
          {!filtered ? (
            <Button className="mt-4" asChild>
              <Link href="/expressions/new">New Label</Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <LabelListTable page={list} state={state} />
            </div>
            <LabelListRail rail={list.rail} page={list.page} state={state} />
          </div>
          <LabelListPager state={state} page={list.page} pageCount={list.pageCount} total={list.total} />
        </>
      )}
    </div>
  );
}
