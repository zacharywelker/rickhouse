import type { Route } from "next";
import Link from "next/link";
import { MissingLinkRowView } from "@/components/housekeeping/missing-link-row";
import { MissingRowView } from "@/components/housekeeping/missing-row";
import { PerPageSelect } from "@/components/housekeeping/per-page-select";
import { SectionNoticeList, SectionNoticesProvider } from "@/components/housekeeping/section-notices";
import { WindowPager } from "@/components/housekeeping/window-pager";
import { Section, SectionDescription, SectionHeader, SectionTitle } from "@/components/ui/section";
import type { MissingRow } from "@/lib/housekeeping/missing-queries";
import {
  MISSING_FIELD_LABELS,
  MISSING_TABS,
  MISSING_TAB_LABELS,
  defaultFieldOf,
  fieldsOf,
  missingKey,
} from "@/lib/housekeeping/missing-rules";
import { pageHref, type PageState } from "@/lib/housekeeping/page-state";
import { PER_PAGE_OPTIONS } from "@/lib/housekeeping/photo-params";
import { cn } from "@/lib/utils";

const EMPTY: Record<string, string> = {
  "distilleries:location": "Every distillery has a place, or you left it blank.",
  "distilleries:registry": "Every living US or Mexican distillery has its number, or you left it blank.",
  "finishes:type": "Every finish has a type, or you left it as Other.",
  "stores:location": "Every store has a place, or is online, or you left it blank.",
  "labels:msrp": "Every label has an MSRP, or its vintages do, or you left it blank.",
  "labels:proof": "Every label has a proof, or its vintages do, or you left it blank.",
  "labels:age": "Every label that takes an age has one, or is marked NAS, or you left it blank.",
  "labels:mashbill": "Every label that takes a mashbill has one, or its distillery is undisclosed, or you left it blank.",
  "labels:distillery": "Every label has a distillery, or its brand is a non-distiller producer, or you left it blank.",
  "bottles:price": "Every bought bottle has a price, or you left it blank.",
  "bottles:store": "Every bought bottle has a store, or you left it blank.",
  "bottles:date": "Every bottle has a date acquired, or you left it blank.",
};

/**
 * Housekeeping's Missing details section: records that lack something this page can fill in, one tab per kind of record and,
 * where a kind lacks more than one thing, a pill per missing thing. Each row is a small form: type, press Enter, on to the
 * next. A record missing two things is under both pills. The window and page size (`mo`, `mp`) are this section's own.
 */
export function MissingSection({
  state,
  counts,
  rows,
  window,
  total,
  stores = [],
}: {
  state: PageState;
  /** `countMissing`: a count per pill (`tab:field`) and per tab. */
  counts: Record<string, number>;
  rows: MissingRow[];
  window: { offset: number; from: number; to: number; hasPrev: boolean; hasNext: boolean };
  total: number;
  /** The owner's stores, for the store picker on a bottle row. */
  stores?: ReadonlyArray<{ id: number; name: string }>;
}) {
  const tab = state.missingTab;
  const field = state.missingField;
  const fields = fieldsOf(tab);
  return (
    <Section aria-labelledby="missing-heading" className="mt-12">
      <SectionHeader>
        <SectionTitle id="missing-heading">Missing details</SectionTitle>
        <SectionDescription>
          Records with something to fill in. Type it and press Enter to save and go on to the next. Where a detail is meant to be blank, leave it, and it
          will not be listed again.
        </SectionDescription>
      </SectionHeader>

      <nav aria-label="Kinds of record with missing details" className="mb-4 flex flex-wrap border-b border-border">
        {MISSING_TABS.map((key) => {
          const current = key === tab;
          const n = counts[key] ?? 0;
          return (
            <Link
              scroll={false}
              key={key}
              href={pageHref(state, { missingTab: key, missingField: defaultFieldOf(key), missingOffset: 0 }) as Route}
              aria-current={current ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm",
                current ? "border-foreground font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                !current && n === 0 && "opacity-60",
              )}
            >
              {MISSING_TAB_LABELS[key]}
              <span className="ml-1.5 tabular-nums text-muted-foreground">{n}</span>
            </Link>
          );
        })}
      </nav>

      {fields.length > 1 ? (
        <nav aria-label="What is missing" className="mb-4 flex flex-wrap gap-2">
          {fields.map((key) => {
            const current = key === field;
            return (
              <Link
                scroll={false}
                key={key}
                href={pageHref(state, { missingField: key, missingOffset: 0 }) as Route}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "border px-3 py-1 text-sm",
                  current ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {MISSING_FIELD_LABELS[key]}
                <span className="ml-1.5 tabular-nums">{counts[missingKey(tab, key)] ?? 0}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
        <PerPageSelect per={state.missingPer} options={PER_PAGE_OPTIONS} label="Missing details per page" param="mp" resetParam="mo" />
      </div>

      <SectionNoticesProvider>
        <SectionNoticeList />
        {rows.length === 0 ? (
          <p className="border border-border bg-card px-4 py-5 text-sm text-muted-foreground">{EMPTY[missingKey(tab, field)] ?? "Nothing is missing here."}</p>
        ) : (
          <div>
            {rows.map((row) =>
              tab === "labels" && (field === "mashbill" || field === "distillery") ? (
                <MissingLinkRowView key={`${tab}:${field}:${row.id}`} field={field} row={row} />
              ) : (
                <MissingRowView key={`${tab}:${field}:${row.id}`} tab={tab} field={field} row={row} stores={stores} />
              ),
            )}
          </div>
        )}
      </SectionNoticesProvider>

      <WindowPager section="missing" state={state} total={total} window={window} />
    </Section>
  );
}
