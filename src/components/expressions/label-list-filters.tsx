"use client";

import * as React from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { FAMILY_ORDER, paletteVar, type ListCategory } from "@/lib/expressions/list-category";
import { chipText } from "@/lib/expressions/list-model";
import { DEFAULT_LIST_STATE, GAP_KINDS, serialiseListState, type GapKind, type LabelListState, type ListGroup } from "@/lib/expressions/list-types";
import { CheckRow, Count } from "./check-row";
import { StyleChecklist } from "./style-checklist";
import type { StyleFacet } from "@/lib/mashbill-styles/filter-query";
import { styleTokenLabel } from "@/lib/mashbill-styles/filter";
import { PickedDescription } from "@/components/picked-description";
import { SEARCH_INPUT_ID } from "@/components/keyboard-shortcuts";

export const GAP_LABELS: Record<GapKind, string> = {
  photo: "Photo", msrp: "MSRP", proof: "Proof", age: "Age", mashbill: "Mashbill", distillery: "Distillery", fact: "Key Fact",
};
const GROUP_LABELS: Record<ListGroup, string> = { brand: "Brand", category: "Category", none: "None" };

type CategoryFacet = { id: number; ids: number[]; category: ListCategory; count: number };
type BrandFacet = { id: number; name: string; count: number };

/** The URL is the state, like the bottle grid: every change writes a new query string. Anything but a page change goes back to page one. */
export function useLabelListState(state: LabelListState) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = React.useTransition();
  // The latest state, picked up by the next click at once; it follows the URL again when the navigation settles, fails or goes Back.
  const [current, setCurrent] = React.useOptimistic(state);
  const apply = React.useCallback(
    (patch: Partial<LabelListState>) => {
      const resetsPage = Object.keys(patch).some((key) => key !== "page");
      const next = { ...current, ...patch, ...(resetsPage ? { page: 1 } : {}) };
      const query = serialiseListState(next);
      startTransition(() => {
        setCurrent(next);
        router.push((query === "" ? pathname : `${pathname}?${query}`) as Route, { scroll: false });
      });
    },
    [current, setCurrent, pathname, router],
  );
  return { apply, pending, current };
}

export function CategoryChecklist({ categories, selected, onToggle }: { categories: CategoryFacet[]; selected: number[]; onToggle: (ids: number[]) => void }) {
  return (
    <div className="max-h-72 min-h-0 flex-1 overflow-y-auto p-1">
      {FAMILY_ORDER.map((family) => {
        const items = categories.filter((c) => c.category.family === family);
        if (items.length === 0) return null;
        return (
          <div key={family} role="group" aria-label={family}>
            <p className="px-2 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{family}</p>
            {items.map((c) => (
              <CheckRow key={c.category.slug} checked={c.ids.every((id) => selected.includes(id))} onToggle={() => onToggle(c.ids)}>
                <span aria-hidden className="size-2.5 shrink-0" style={{ background: paletteVar(c.category.paletteKey) }} />
                <span className="min-w-0 flex-1 truncate">{c.category.name}</span>
                <Count n={c.count} />
              </CheckRow>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function BrandChecklist({ brands, selected, onToggle }: { brands: BrandFacet[]; selected: number[]; onToggle: (id: number) => void }) {
  const [find, setFind] = React.useState("");
  const needle = find.trim().toLowerCase();
  const shown = (needle === "" ? brands : brands.filter((b) => b.name.toLowerCase().includes(needle)))
    .slice()
    .sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)));
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a brand…" aria-label="Find a brand" className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
      </div>
      <div className="max-h-64 min-h-0 flex-1 overflow-y-auto p-1">
        {shown.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches.</p> : null}
        {shown.map((b) => (
          <CheckRow key={b.id} checked={selected.includes(b.id)} onToggle={() => onToggle(b.id)}>
            <span className="min-w-0 flex-1 truncate">{b.name}</span>
            <Count n={b.count} />
          </CheckRow>
        ))}
      </div>
    </>
  );
}

export function IncompleteChecklist({ value, gapCounts, gapAny, onChange }: { value: LabelListState["incomplete"]; gapCounts: Record<GapKind, number>; gapAny: number; onChange: (next: LabelListState["incomplete"]) => void }) {
  const kinds = Array.isArray(value) ? value : [];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-1">
      <CheckRow checked={value === "any"} onToggle={() => onChange(value === "any" ? null : "any")}>
        <span className="min-w-0 flex-1">Any Missing Detail</span>
        <Count n={gapAny} />
      </CheckRow>
      {GAP_KINDS.map((kind) => (
        <CheckRow
          key={kind}
          checked={kinds.includes(kind)}
          onToggle={() => {
            const next = kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind];
            onChange(next.length === 0 ? null : next);
          }}
        >
          <span className="min-w-0 flex-1">{GAP_LABELS[kind]}</span>
          <Count n={gapCounts[kind]} />
        </CheckRow>
      ))}
      <p className="px-2 pb-2 pt-3 text-xs text-muted-foreground">
        A label is incomplete when it lacks a photo, MSRP, proof, age, mashbill or distillery that Housekeeping would ask for, or the key fact for its spirit (a tequila&apos;s class, a gin&apos;s style). Anything marked Leave blank in Housekeeping does not count.
      </p>
    </div>
  );
}

function Chip({ text, picked, onClear, children, width = "w-72" }: { text: ReturnType<typeof chipText>; picked: readonly string[]; onClear: () => void; children: React.ReactNode; width?: string }) {
  const describedBy = React.useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Filter by ${text.label.toLowerCase()}`} aria-describedby={picked.length > 0 ? describedBy : undefined} className={cn("rounded-full", text.active && "border-primary/50 text-primary")}>
          {text.label}
          {text.suffix ? <span className="max-w-32 truncate"> · {text.suffix}</span> : null}
          <ChevronDown aria-hidden className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PickedDescription id={describedBy} picked={picked} />
      <PopoverContent role="dialog" aria-label={`${text.label} filter`} collisionPadding={16} className={cn("flex max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-2rem)] flex-col p-0", width)}>
        {/* On a short or narrow screen the list (one box per popover) scrolls and the Clear row stays in view. */}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        <div className="flex shrink-0 justify-end border-t border-border p-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={!text.active}>
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function LabelListFilters({
  state: server, categories, brands, styles, gapCounts, gapAny, total,
}: {
  state: LabelListState; categories: CategoryFacet[]; brands: BrandFacet[]; styles: StyleFacet[]; gapCounts: Record<GapKind, number>; gapAny: number; total: number;
}) {
  // `server` is what the page last rendered; `state` is the latest, with any pick whose navigation has not finished yet.
  const { apply, current: state } = useLabelListState(server);
  const [search, setSearch] = React.useState(state.q ?? "");
  const [prevQ, setPrevQ] = React.useState(state.q);
  if (state.q !== prevQ) {
    setPrevQ(state.q);
    setSearch((typed) => (typed.trim() === (state.q ?? "") ? typed : (state.q ?? "")));
  }
  const toggle = (key: "brandIds", id: number) => apply({ [key]: state[key].includes(id) ? state[key].filter((v) => v !== id) : [...state[key], id] });
  const categoryNames = categories.filter((c) => c.ids.some((id) => state.categoryIds.includes(id))).map((c) => c.category.name);
  const toggleCategory = (ids: number[]) => apply({ categoryIds: ids.every((id) => state.categoryIds.includes(id)) ? state.categoryIds.filter((v) => !ids.includes(v)) : [...new Set([...state.categoryIds, ...ids])] });
  const brandNames = brands.filter((b) => state.brandIds.includes(b.id)).map((b) => b.name);
  const styleNames = state.styles.map(styleTokenLabel);
  const incompleteNames = Array.isArray(state.incomplete) ? state.incomplete.map((k) => GAP_LABELS[k]) : [];
  const filtering = state.q !== null || state.brandIds.length > 0 || state.categoryIds.length > 0 || state.styles.length > 0 || state.incomplete !== null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          apply({ q: search.trim() === "" ? null : search.trim() });
        }}
        className="relative min-w-56 flex-1"
      >
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          id={SEARCH_INPUT_ID}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search Brand, Label Or Category…"
          aria-label="Search labels"
          className="h-9 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </form>

      <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2">
        <Chip text={chipText("Category", categoryNames)} picked={categoryNames} onClear={() => apply({ categoryIds: [] })}>
          <CategoryChecklist categories={categories} selected={state.categoryIds} onToggle={toggleCategory} />
        </Chip>
        <Chip text={chipText("Brand", brandNames)} picked={brandNames} onClear={() => apply({ brandIds: [] })}>
          <BrandChecklist brands={brands} selected={state.brandIds} onToggle={(id) => toggle("brandIds", id)} />
        </Chip>
        {/* The chip is narrow, so it shows the style without its family; the description keeps both. */}
        <Chip text={chipText("Mashbill Style", styleNames.map((name) => name.split(" · ").at(-1)!))} picked={styleNames} onClear={() => apply({ styles: [] })}>
          <StyleChecklist facets={styles} selected={state.styles} onChange={(next) => apply({ styles: next })} showCounts />
        </Chip>
        <Chip text={chipText("Incomplete", incompleteNames, state.incomplete)} picked={state.incomplete === "any" ? ["Any Missing Detail"] : incompleteNames} onClear={() => apply({ incomplete: null })} width="w-80">
          <IncompleteChecklist value={state.incomplete} gapCounts={gapCounts} gapAny={gapAny} onChange={(incomplete) => apply({ incomplete })} />
        </Chip>
      </div>

      <div role="group" aria-label="Group" className="flex items-center gap-1">
        <span className="text-xs text-muted-foreground">Group</span>
        {(Object.keys(GROUP_LABELS) as ListGroup[]).map((group) => (
          <Button key={group} type="button" size="sm" variant={state.group === group ? "default" : "outline"} aria-pressed={state.group === group} className="rounded-full" onClick={() => apply({ group })}>
            {GROUP_LABELS[group]}
          </Button>
        ))}
      </div>

      {filtering ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => apply({ ...DEFAULT_LIST_STATE, group: state.group, sort: state.sort, desc: state.desc, pageSize: state.pageSize })}>
          <X aria-hidden className="size-4" />
          Clear Filters
        </Button>
      ) : null}

      <span className="ml-auto text-sm tabular-nums text-muted-foreground">
        {total} label{total === 1 ? "" : "s"}
      </span>
    </div>
  );
}
