"use client";

import * as React from "react";
import { Check, LayoutGrid, Rows3, Search, X } from "lucide-react";
import { useCurrencySymbol } from "@/components/currency-context";
import { Badge } from "@/components/ui/badge";
import { Button, SELECTED_CONTROL } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { BOTTLE_STATUSES } from "@/db/schema";
import { DEFAULT_FILTERS, activeFilterCount, isDefaultStatuses, type BottleFilters, type Range } from "@/lib/bottles/filters";
import type { Option } from "@/lib/admin/types";
import { StyleChecklist } from "@/components/expressions/style-checklist";
import type { StyleFacet } from "@/lib/mashbill-styles/filter-query";
import type { StyleToken } from "@/lib/mashbill-styles/filter";
import { PickedDescription } from "@/components/picked-description";
import { styleTokenLabel } from "@/lib/mashbill-styles/filter";
import { SEARCH_INPUT_ID } from "@/components/keyboard-shortcuts";
import { useGridFilters } from "./use-grid-filters";
import { DetailFilterChips, DetailFilters } from "./detail-filters";

export type FilterOptions = {
  categories: Option[];
  brands: Option[];
  distilleries: Option[];
  mashbills: Option[];
  styles: StyleFacet[];
  finishes: Option[];
  stores: Option[];
  tags: Option[];
};

type IdKey = "categoryIds" | "brandIds" | "distilleryIds" | "mashbillIds" | "finishIds" | "storeIds" | "tagIds";

function EntityFilter({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: Option[];
  selected: number[];
  onToggle: (id: number) => void;
}) {
  const [query, setQuery] = React.useState("");
  const needle = query.trim().toLowerCase();
  const shown = needle === "" ? options : options.filter((o) => o.label.toLowerCase().includes(needle));
  const describedBy = React.useId();
  const picked = options.filter((o) => selected.includes(o.value)).map((o) => o.label);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Filter by ${label.toLowerCase()}`}
          aria-describedby={picked.length > 0 ? describedBy : undefined}
          className={cn(selected.length > 0 && "border-primary/50 text-primary")}
        >
          {label}
          {selected.length > 0 ? <Badge className="ml-1 border-primary/40 text-primary">{selected.length}</Badge> : null}
        </Button>
      </PopoverTrigger>
      <PickedDescription id={describedBy} picked={picked} />
      <PopoverContent className="w-72 p-0">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${label.toLowerCase()}…`}
            aria-label={`Search ${label.toLowerCase()}`}
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <ul className="max-h-64 overflow-y-auto p-1">
          {shown.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches.</li>
          ) : (
            shown.map((option) => {
              const active = selected.includes(option.value);
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    onClick={() => onToggle(option.value)}
                    aria-pressed={active}
                    className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm hover:bg-muted"
                  >
                    <Check className={cn("size-4 shrink-0", active ? "opacity-100 text-primary" : "opacity-0")} />
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {option.hint ? (
                      <span className="shrink-0 truncate text-xs text-muted-foreground">{option.hint}</span>
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function StyleFilter({ facets, selected, onChange }: { facets: StyleFacet[]; selected: StyleToken[]; onChange: (next: StyleToken[]) => void }) {
  const describedBy = React.useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Filter by mashbill style" aria-describedby={selected.length > 0 ? describedBy : undefined} className={cn(selected.length > 0 && "border-primary/50 text-primary")}>
          Mashbill Style
          {selected.length > 0 ? <Badge className="ml-1 border-primary/40 text-primary">{selected.length}</Badge> : null}
        </Button>
      </PopoverTrigger>
      <PickedDescription id={describedBy} picked={selected.map(styleTokenLabel)} />
      {/* The list is the one scrolling box; on a short screen the popover shrinks to the space left. */}
      <PopoverContent className="flex max-h-[var(--radix-popover-content-available-height)] w-72 flex-col p-0" collisionPadding={16}>
        <StyleChecklist facets={facets} selected={selected} onChange={onChange} showCounts={false} />
      </PopoverContent>
    </Popover>
  );
}

function RangeFilter({
  label,
  suffix,
  value,
  onChange,
}: {
  label: string;
  suffix?: string;
  value: Range;
  onChange: (next: Range) => void;
}) {
  const active = value.min !== null || value.max !== null;
  const id = React.useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Filter by ${label.toLowerCase()}`}
          className={cn(active && "border-primary/50 text-primary")}
        >
          {label}
          {active ? (
            <Badge className="ml-1 border-primary/40 text-primary">
              {value.min ?? "…"}–{value.max ?? "…"}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3">
        <div className="flex items-end gap-2">
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor={`${id}-min`} className="text-xs">
              Min
            </Label>
            <Input
              id={`${id}-min`}
              type="number"
              value={value.min ?? ""}
              onChange={(e) => onChange({ ...value, min: e.target.value === "" ? null : Number(e.target.value) })}
              className="h-9"
            />
          </div>
          <span className="pb-2 text-muted-foreground">–</span>
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor={`${id}-max`} className="text-xs">
              Max{suffix ? ` (${suffix})` : ""}
            </Label>
            <Input
              id={`${id}-max`}
              type="number"
              value={value.max ?? ""}
              onChange={(e) => onChange({ ...value, max: e.target.value === "" ? null : Number(e.target.value) })}
              className="h-9"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function FilterBar({
  filters,
  options,
  columns,
  total,
}: {
  filters: BottleFilters;
  options: FilterOptions;
  columns: Array<{ id: string; label: string }>;
  total: number;
}) {
  const { apply, toggleId, current } = useGridFilters(filters);
  const currencySymbol = useCurrencySymbol();
  const [search, setSearch] = React.useState(current.q ?? "");
  // Eleven filter buttons push the first bottle off a phone screen, so below
  // `sm` they live behind a disclosure. Open it if filters are already on:
  // a narrowed list with no visible reason why is the worse failure.
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const active = activeFilterCount(current);

  // Back/forward or a cleared filter changes `q` under the box; follow it, but leave the box alone when it already says the same
  // (a trailing space someone is typing is not a difference).
  const [prevQ, setPrevQ] = React.useState(current.q);
  if (current.q !== prevQ) {
    setPrevQ(current.q);
    setSearch((typed) => (typed.trim() === (current.q ?? "") ? typed : (current.q ?? "")));
  }

  // Search the collection as the user types; keep a short debounce so a
  // multiword query does not navigate once per keystroke. Only typing (or a new
  // apply, which carries the latest filters) starts the timer: the q it compares
  // with is read from a ref, so a pick elsewhere never resends the search.
  const latestQ = React.useRef(current.q);
  React.useEffect(() => {
    latestQ.current = current.q;
  });
  React.useEffect(() => {
    const query = search.trim();
    if (query === (latestQ.current ?? "")) return;
    const timeout = window.setTimeout(() => apply({ q: query || null }), 250);
    return () => window.clearTimeout(timeout);
  }, [search, apply]);

  // Escape closes the mobile filter panel, like every other dismissable
  // surface here. Radix handles its own popovers; this disclosure is ours.
  React.useEffect(() => {
    if (!filtersOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filtersOpen]);

  const entities: Array<{ key: IdKey; label: string; options: Option[] }> = [
    { key: "categoryIds", label: "Category", options: options.categories },
    { key: "brandIds", label: "Brand", options: options.brands },
    { key: "distilleryIds", label: "Distillery", options: options.distilleries },
    { key: "mashbillIds", label: "Mashbill", options: options.mashbills },
    { key: "finishIds", label: "Finish / Cask Type", options: options.finishes },
    { key: "storeIds", label: "Store", options: options.stores },
    { key: "tagIds", label: "Tag", options: options.tags },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply({ q: search.trim() === "" ? null : search.trim() });
          }}
          className="flex min-w-56 flex-1 items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id={SEARCH_INPUT_ID}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search brand, label, distillery, notes…"
              aria-label="Search bottles"
              className="h-9 pl-9"
            />
          </div>
          <Button type="submit" variant="outline" size="sm" aria-label="Search now">
            Search
          </Button>
        </form>

        <div className="flex items-center gap-1 border border-border p-0.5">
          <Button
            type="button"
            variant={current.view === "table" ? "default" : "ghost"}
            size="sm"
            onClick={() => apply({ view: "table" })}
            aria-pressed={current.view === "table"}
            className={current.view === "table" ? SELECTED_CONTROL : undefined}
            title="Table view"
          >
            <Rows3 className="size-4 sm:hidden" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Table</span>
          </Button>
          <Button
            type="button"
            variant={current.view === "gallery" ? "default" : "ghost"}
            size="sm"
            onClick={() => apply({ view: "gallery" })}
            aria-pressed={current.view === "gallery"}
            className={current.view === "gallery" ? SELECTED_CONTROL : undefined}
            title="Gallery view"
          >
            <LayoutGrid className="size-4 sm:hidden" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Gallery</span>
          </Button>
        </div>

        {current.view === "table" ? (
          <Popover>
            <PopoverTrigger asChild>
              {/* Hidden on phones: it tunes the table, and the phone shows cards. */}
              <Button variant="outline" size="sm" className="hidden md:inline-flex">
                Columns
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-2">
              <ul className="flex flex-col">
                {columns.map((column) => {
                  const hidden = current.hidden.includes(column.id);
                  return (
                    <li key={column.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-muted">
                      <Checkbox
                        id={`col-${column.id}`}
                        checked={!hidden}
                        onCheckedChange={() =>
                          apply({
                            hidden: hidden
                              ? current.hidden.filter((id) => id !== column.id)
                              : [...current.hidden, column.id],
                          })
                        }
                      />
                      <Label htmlFor={`col-${column.id}`} className="flex-1 cursor-pointer text-foreground">
                        {column.label}
                      </Label>
                    </li>
                  );
                })}
              </ul>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 sm:hidden">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={filtersOpen}
          aria-controls="filter-row"
          onClick={() => setFiltersOpen((v) => !v)}
          className={cn(active > 0 && "border-primary/50 text-primary")}
        >
          Filters
          {active > 0 ? <Badge className="ml-1 border-primary/40 text-primary">{active}</Badge> : null}
        </Button>
        <span className="text-sm tabular-nums text-muted-foreground">
          {total} bottle{total === 1 ? "" : "s"}
        </span>
      </div>

      <div
        id="filter-row"
        className={cn("flex-wrap items-center gap-2 sm:flex", filtersOpen ? "flex" : "hidden")}
      >
        <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex">
          Filter
        </span>

        {entities.map((entity) => (
          <React.Fragment key={entity.key}>
            <EntityFilter
              label={entity.label}
              options={entity.options}
              selected={current[entity.key]}
              onToggle={(id) => toggleId(entity.key, id)}
            />
            {entity.key === "mashbillIds" ? <StyleFilter facets={options.styles} selected={current.styles} onChange={(styles) => apply({ styles })} /> : null}
          </React.Fragment>
        ))}

        <RangeFilter label="Proof" value={current.proof} onChange={(proof) => apply({ proof })} />
        <RangeFilter label="Age" suffix="yr" value={current.age} onChange={(age) => apply({ age })} />
        <RangeFilter label="Price" suffix={currencySymbol} value={current.price} onChange={(price) => apply({ price })} />

        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              aria-label="Filter by status"
              className={cn(!isDefaultStatuses(current.statuses) && "border-primary/50 text-primary")}
            >
              Status
              {!isDefaultStatuses(current.statuses) ? (
                <Badge className="ml-1 border-primary/40 text-primary">
                  {current.statuses.length > 0 ? current.statuses.length : "All"}
                </Badge>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-44 p-2">
            <ul className="flex flex-col">
              {BOTTLE_STATUSES.map((status) => {
                // An empty list is every status, so every box reads as ticked.
                const shown = current.statuses.length > 0 ? current.statuses : [...BOTTLE_STATUSES];
                const on = shown.includes(status);
                return (
                  <li key={status} className="flex items-center gap-2 px-2 py-1.5 hover:bg-muted">
                    <Checkbox
                      id={`status-${status}`}
                      checked={on}
                      onCheckedChange={() => {
                        const next = on ? shown.filter((s) => s !== status) : [...shown, status];
                        apply({ statuses: next.length === BOTTLE_STATUSES.length ? [] : next });
                      }}
                    />
                    <Label htmlFor={`status-${status}`} className="flex-1 cursor-pointer capitalize text-foreground">
                      {status}
                    </Label>
                  </li>
                );
              })}
            </ul>
            <div className="mt-1 flex gap-1 border-t border-border pt-2">
              <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={() => apply({ statuses: [] })}>
                Show all
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="flex-1"
                onClick={() => apply({ statuses: DEFAULT_FILTERS.statuses })}
              >
                On shelf
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={current.open === "open"}
          onClick={() => apply({ open: current.open === "open" ? "any" : "open" })}
          className={cn(current.open === "open" && "border-primary/50 text-primary")}
        >
          Open only
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={current.favorite}
          onClick={() => apply({ favorite: !current.favorite })}
          className={cn(current.favorite && "border-primary/50 text-primary")}
        >
          Favorites
        </Button>

        <DetailFilters filters={current} apply={apply} />

        {active > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              apply({
                ...DEFAULT_FILTERS,
                // Clearing filters is not the same as resetting the view.
                sort: current.sort,
                desc: current.desc,
                view: current.view,
                hidden: current.hidden,
                pageSize: current.pageSize,
              })
            }
          >
            <X className="size-4" />
            Clear {active} filter{active === 1 ? "" : "s"}
          </Button>
        ) : null}

        <span className="ml-auto hidden text-sm tabular-nums text-muted-foreground sm:inline">
          {total} bottle{total === 1 ? "" : "s"}
        </span>
      </div>

      <DetailFilterChips filters={current} apply={apply} />
    </div>
  );
}
