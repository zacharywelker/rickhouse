import type { Metadata } from "next";
import { db } from "@/db";
import { categories } from "@/db/schema";
import type { FieldGroup } from "@/db/schema";
import { History } from "@/components/journal/history";
import { Pager } from "@/components/journal/pager";
import { requireSession } from "@/lib/auth";
import { headlineText } from "@/lib/journal/headline";
import { parseJournalUrl } from "@/lib/journal/url";
import { queryTastings, queryWeekSummary } from "@/lib/tastings";

export const metadata: Metadata = { title: "Journal" };

const panel = "rounded-[8px] border border-foreground bg-background shadow-[3px_3px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]";
const sectionHead = "flex items-center border-b-2 border-foreground pb-1.5";

/** Journal: headline, the writing area (Task 6), and the history list with its detail pane (Task 9). */
export default async function JournalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSession();

  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) if (typeof value === "string") params.set(key, value);
  const url = parseJournalUrl(params);

  const since = new Date();
  since.setDate(since.getDate() - 6);
  const sinceIso = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, "0")}-${String(since.getDate()).padStart(2, "0")}`;

  const [history, week, categoryRows] = await Promise.all([
    queryTastings(user.id, { page: url.page, size: url.size, q: url.q, sort: url.sort, category: url.category || undefined, minRating: url.minRating || undefined, flavor: url.flavor || undefined }),
    queryWeekSummary(user.id, sinceIso),
    db.select({ name: categories.name, fieldGroup: categories.fieldGroup }).from(categories),
  ]);
  const groups = new Map<string, FieldGroup>();
  for (const c of categoryRows) if (!groups.has(c.name)) groups.set(c.name, c.fieldGroup);

  const headline = headlineText(history.total, week);
  const selected = history.rows.find((r) => r.id === url.sel) ?? history.rows[0] ?? null;

  return (
    <div className="mx-auto w-full max-w-[900px]">
      <h1 className="font-display text-[34px] leading-[1.1] font-semibold tracking-[-0.01em]">Journal</h1>
      <p data-testid="headline" className="mt-1 mb-4 min-h-[22px] font-display text-[17px] leading-[1.3] text-muted-foreground">{headline}</p>

      <section aria-label="Tonight's pour" className={`${panel} px-[18px] pt-2.5 pb-3.5`}>
        <div className={sectionHead}><h2 className="font-display text-xl font-semibold">Tonight&rsquo;s pour</h2></div>
      </section>

      <div className={`${sectionHead} mt-10`}>
        <h2 className="font-display text-xl font-semibold">History</h2>
        <span className="ml-auto text-[13px] text-muted-foreground">{history.total} {history.total === 1 ? "tasting" : "tastings"}</span>
      </div>

      {history.total === 0 ? (
        <p data-testid="history-empty" className="px-2 py-[26px] text-center text-muted-foreground">No tastings yet. Write your first one in Tonight&rsquo;s pour above.</p>
      ) : (
        <>
          <div className="mt-1 grid grid-cols-[360px_minmax(0,1fr)] items-start gap-[22px]">
            <History rows={history.rows} groups={groups} url={url} selectedId={selected?.id ?? null} />
            <aside data-testid="pane" aria-label="Selected tasting" className={`${panel} sticky top-2.5 self-start px-[18px] pt-2.5 pb-3.5`}>
              <h3 className="font-display text-[22px] leading-tight font-semibold">{selected?.name}</h3>
            </aside>
          </div>
          <Pager url={url} page={history.page} pageCount={history.pageCount} total={history.total} />
        </>
      )}
    </div>
  );
}
