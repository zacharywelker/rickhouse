import type { Metadata, Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Composer } from "@/components/journal/composer";
import { DetailPane } from "@/components/journal/detail-pane";
import { History } from "@/components/journal/history";
import { JournalBridge } from "@/components/journal/journal-bridge";
import { HistoryControls } from "@/components/journal/history-controls";
import { Pager } from "@/components/journal/pager";
import { requireSession } from "@/lib/auth";
import { headlineText } from "@/lib/journal/headline";
import { journalHref, paramsFromRecord, parseJournalUrl } from "@/lib/journal/url";
import { countTastings, queryLabelTastings, queryTastings, queryWeekSummary, tastingCategories, tastingPage, type TastingQuery } from "@/lib/tastings";

export const metadata: Metadata = { title: "Journal" };

const sectionHead = "flex items-center border-b-2 border-foreground pb-1.5";

/** Journal: headline, the writing area (Task 6), and the history list with its detail pane (Task 9). */
export default async function JournalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSession();

  const raw = await searchParams;
  const url = parseJournalUrl(paramsFromRecord(raw));

  const since = new Date();
  since.setDate(since.getDate() - 6);
  const sinceIso = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, "0")}-${String(since.getDate()).padStart(2, "0")}`;

  const query: TastingQuery = { page: url.page, size: url.size, q: url.q, sort: url.sort, category: url.category || undefined, minRating: url.minRating || undefined, flavor: url.flavor || undefined };
  const [history, week, accountTotal, categories] = await Promise.all([
    queryTastings(user.id, query),
    queryWeekSummary(user.id, sinceIso),
    countTastings(user.id),
    tastingCategories(user.id),
  ]);

  const headline = headlineText(accountTotal, week);
  let selected = history.rows.find((r) => r.id === url.sel) ?? null;
  if (!selected && url.sel !== null) {
    // A pour picked from the pane can be on another page of this list: go to that page (the same filters and sort) with it highlighted.
    const page = await tastingPage(user.id, url.sel, query);
    if (page !== null && page !== history.page) redirect(journalHref({ ...url, page }) as Route);
  }
  selected ??= history.rows[0] ?? null;
  const labelRows = selected ? await queryLabelTastings(user.id, selected.labelId) : [];

  return (
    <JournalBridge>
    <div className="mx-auto w-full max-w-[900px]">
      <h1 className="font-display text-[34px] leading-[1.1] font-semibold tracking-[-0.01em]">Journal</h1>
      <p data-testid="headline" className="mt-1 mb-4 min-h-[22px] font-display text-[17px] leading-[1.3] text-muted-foreground">{headline}</p>

      <Composer />

      <div className={`${sectionHead} mt-10`}>
        <h2 className="font-display text-xl font-semibold">History</h2>
        <span className="ml-auto text-[13px] text-muted-foreground">{history.total} {history.total === 1 ? "tasting" : "tastings"}</span>
      </div>

      {accountTotal > 0 ? <HistoryControls url={url} categories={categories} /> : null}

      {history.total === 0 ? (
        <p data-testid="history-empty" className="px-2 py-[26px] text-center text-muted-foreground">
          {accountTotal === 0 ? <>No tastings yet. Write your first one in Tonight&rsquo;s pour above.</> : <>No tastings match. <Link href={journalHref({ size: url.size, sort: url.sort }) as Route} className="underline">Clear filters</Link></>}
        </p>
      ) : (
        <>
          <div className="mt-1 grid grid-cols-1 items-start lg:grid-cols-[360px_minmax(0,1fr)] gap-[22px]">
            <History rows={history.rows} url={url} selectedId={selected?.id ?? null} />
            {selected ? <DetailPane key={selected.labelId} selected={selected} labelRows={labelRows} url={url} /> : null}
          </div>
          <Pager url={url} page={history.page} pageCount={history.pageCount} total={history.total} />
        </>
      )}
    </div>
    </JournalBridge>
  );
}
