import type { Metadata, Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Composer } from "@/components/journal/composer";
import { DetailPane } from "@/components/journal/detail-pane";
import { CompareTray, CompareView } from "@/components/journal/compare";
import { History } from "@/components/journal/history";
import { JournalBridge } from "@/components/journal/journal-bridge";
import { HistoryControls } from "@/components/journal/history-controls";
import { Pager } from "@/components/journal/pager";
import { requireSession } from "@/lib/auth";
import { headlineText } from "@/lib/journal/headline";
import { journalHref, paramsFromRecord, parseJournalUrl } from "@/lib/journal/url";
import { countTastings, ownedBottleTarget, queryLabelTastings, queryTastings, queryTastingsByIds, queryWeekSummary, tastingCategories, tastingPage, type TastingQuery } from "@/lib/tastings";

export const metadata: Metadata = { title: "Journal" };

const sectionHead = "flex items-center border-b-2 border-section-rule pb-1.5";

/** Journal: headline, the writing area (Task 6), and the history list with its detail pane (Task 9). */
export default async function JournalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSession();

  const raw = await searchParams;
  const parsed = parseJournalUrl(paramsFromRecord(raw));

  const since = new Date();
  since.setDate(since.getDate() - 6);
  const sinceIso = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, "0")}-${String(since.getDate()).padStart(2, "0")}`;

  const query: TastingQuery = { page: parsed.page, size: parsed.size, q: parsed.q, sort: parsed.sort, category: parsed.category || undefined, minRating: parsed.minRating || undefined, flavor: parsed.flavor || undefined };
  const [history, week, accountTotal, categories, compared] = await Promise.all([
    queryTastings(user.id, query),
    queryWeekSummary(user.id, sinceIso),
    countTastings(user.id),
    tastingCategories(user.id),
    // Only pours that still exist and are the owner's survive; a stale or foreign id in `cmp` is dropped silently (ids here are parsed integers).
    queryTastingsByIds(user.id, parsed.cmp),
  ]);
  // `pour` only seeds the writing area; links built from `url` must not carry it along.
  const initialTarget = parsed.pour === null ? undefined : ((await ownedBottleTarget(user.id, parsed.pour)) ?? undefined);
  const url = { ...parsed, pour: null, cmp: compared.map((row) => row.id) };
  const comparing = url.cv && compared.length >= 2;

  const headline = headlineText(accountTotal, week);
  let selected = history.rows.find((r) => r.id === url.sel) ?? null;
  if (!selected && url.sel !== null && !comparing) {
    // A pour picked from the pane can be on another page of this list: go to that page (the same filters and sort) with it highlighted.
    const page = await tastingPage(user.id, url.sel, query);
    if (page !== null && page !== history.page) redirect(journalHref({ ...url, page }) as Route);
    // Outside the filters (an other pour or a trend dot of the label): the pane still shows it, though no row is highlighted. Owner-scoped; a stale id falls through to the first row.
    if (page === null) selected = (await queryTastingsByIds(user.id, [url.sel]))[0] ?? null;
  }
  selected ??= history.rows[0] ?? null;
  const labelRows = selected && !comparing ? await queryLabelTastings(user.id, selected.labelId) : [];
  // The first-pour card offers a comparison only when the owner has another pour of that spirit.
  const compareSameCategory = selected && !comparing && labelRows.length === 1 ? (await queryTastings(user.id, { page: 1, size: 10, category: selected.categoryName })).total > 1 : false;

  return (
    <JournalBridge>
    <div className="w-full">
      <h1 className="page-title">Journal</h1>
      <p data-testid="headline" className="mt-1 mb-4 min-h-[22px] font-display text-[17px] leading-[1.3] text-muted-foreground">{headline}</p>

      <Composer initialTarget={initialTarget} />

      <div className={`${sectionHead} mt-10`}>
        <h2 className="font-display text-xl font-semibold">History</h2>
        <span className="ml-auto text-[13px] text-muted-foreground">{history.total} {history.total === 1 ? "tasting" : "tastings"}</span>
      </div>

      {accountTotal > 0 && !comparing ? <HistoryControls url={url} categories={categories} /> : null}

      {comparing ? (
        <CompareView rows={compared} url={url} />
      ) : history.total === 0 ? (
        <p data-testid="history-empty" className="px-2 py-[26px] text-center text-muted-foreground">
          {accountTotal === 0 ? <>No tastings yet. Write your first one above.</> : <>No tastings match. <Link href={journalHref({ size: url.size, sort: url.sort }) as Route} className="underline">Clear filters</Link></>}
        </p>
      ) : (
        <>
          <div className="mt-1 grid grid-cols-1 items-start lg:grid-cols-[minmax(360px,5fr)_minmax(0,7fr)] gap-[22px]">
            <History rows={history.rows} url={url} selectedId={selected?.id ?? null} />
            {selected ? <DetailPane key={selected.labelId} selected={selected} labelRows={labelRows} url={url} compareSameCategory={compareSameCategory} /> : null}
          </div>
          <Pager url={url} page={history.page} pageCount={history.pageCount} total={history.total} />
        </>
      )}
      {comparing ? null : <CompareTray url={url} />}
    </div>
    </JournalBridge>
  );
}
