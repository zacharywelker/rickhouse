"use client";

import * as React from "react";
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { words } from "@/lib/expressions/label-search";
import { quickCreateAction } from "@/app/(app)/admin/actions";
import { DETAILED_RESOURCES, type DetailedResource, type Option, type ReferenceResource } from "@/lib/admin/types";
import { companyPrefill } from "@/lib/admin/distillery-defaults";
import type { CategoryKind } from "@/lib/expressions/rules";
import { CreateWithDetailsDialog } from "./create-with-details-dialog";

type Props = {
  id: string;
  /** Id of the field's <label>; combined with the trigger's own text so the
   * accessible name reads "Distillery, Bardstown Bourbon Company". */
  labelledBy: string;
  /**
   * Null disables inline create. Mashbills are the case: their grains must
   * total 100, so there is nothing sensible to make from a name alone.
   */
  resource: ReferenceResource | null;
  /**
   * Offers to create with the whole form too. Set automatically for companies,
   * brands and distilleries; a mashbill (no quick create: its recipe has to add
   * up) passes it here.
   */
  detailResource?: DetailedResource;
  options: Option[];
  /** Shown in place of the create row when `resource` is null. */
  emptyHint?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  onOptionCreated: (option: Option) => void;
  /** Ids that would create a loop — the row itself and its descendants. */
  excludeIds?: ReadonlySet<number>;
  invalid?: boolean;
  /** The field must be filled to save: announced to screen readers, and shown on an empty chip. */
  required?: boolean;
  /** Id of the field's error text, so the error is read with the control. */
  describedBy?: string | undefined;
  placeholder?: string;
  /** A country-bound picker uses the full create form so its country is recorded. */
  defaultCountry?: string;
  brand?: Option;
  /** What a finish is called here ("cask type" for some spirits); only the finish popup reads it. */
  detailNoun?: string;
  /** A distillery's label spirit, for the add-distillery popup. */
  detailKind?: CategoryKind;
  /** "bourbon" or "rye", for the add-mashbill popup. */
  detailCategory?: string;
  /** The data-sheet look: a compact chip trigger (the value alone, no box). */
  chip?: boolean | "bar";
  /** With `chip`: the colour of a small square before the value (the category's), which also makes the trigger a chip rather than a box. */
  swatch?: string | undefined;
  /** With `chip` and no swatch: a dim name before the value, so the trigger reads as a labelled chip ("Store Seelbach's"). */
  chipLabel?: string | undefined;
};

/**
 * A picker that can create what you are looking for without leaving the form.
 *
 * Per SPEC M2 this is the single biggest source of friction in this kind of
 * app: you are halfway through adding a bottle, realise the distillery does
 * not exist yet, and have to abandon the form to go make one. Typing a name
 * that does not match offers "Create it" right there.
 */
export function ReferenceCombobox({
  id,
  labelledBy,
  resource,
  detailResource,
  options,
  value,
  onChange,
  onOptionCreated,
  excludeIds,
  invalid,
  required,
  describedBy,
  emptyHint,
  placeholder,
  defaultCountry,
  detailNoun,
  detailKind,
  detailCategory,
  brand,
  chip = false,
  swatch,
  chipLabel,
}: Props) {
  const searchPlaceholder = placeholder ?? (resource === null ? "Search…" : "Search or create…");
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [detailing, setDetailing] = React.useState(false);
  const detailed: DetailedResource | null =
    detailResource ?? ((DETAILED_RESOURCES as readonly string[]).includes(resource ?? "") ? (resource as DetailedResource) : null);
  const [error, setError] = React.useState<string | null>(null);

  const selectable = React.useMemo(
    () => (excludeIds ? options.filter((o) => !excludeIds.has(o.value)) : options),
    [options, excludeIds],
  );

  const selected = React.useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  const needle = query.trim().toLowerCase();
  const defaultCompanyId = companyPrefill(query, brand?.label ?? null) ? brand?.companyId : undefined;
  // Each typed word on its own, anywhere in the option: "Pursuit Double Oak"
  // finds "Pursuit Spirits Double Oak", which a whole-phrase match misses.
  const matches = React.useMemo(() => {
    const terms = words(needle);
    if (terms.length === 0) return selectable;
    return selectable.filter((o) => {
      const haystack = words(o.label).join(" ");
      return terms.every((term) => haystack.includes(term));
    });
  }, [selectable, needle]);

  const exactExists = selectable.some((o) => o.label.toLowerCase() === needle);
  const canCreate = resource !== null && needle.length > 0 && !exactExists;
  // A mashbill has no name to type, so its form is always on offer.
  const canDetail = detailed !== null && !exactExists && (needle.length > 0 || resource === null);

  async function create() {
    const name = query.trim();
    if (resource === null || name === "" || creating) return;
    setCreating(true);
    setError(null);
    const result = await quickCreateAction(resource, name, defaultCompanyId, defaultCountry);
    setCreating(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onOptionCreated(result.option);
    onChange(result.option.value);
    setQuery("");
    setOpen(false);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              role="combobox"
              aria-labelledby={`${labelledBy} ${id}`}
              aria-expanded={open}
              aria-invalid={invalid ? true : undefined}
              aria-required={required ? true : undefined}
              aria-describedby={invalid ? describedBy : undefined}
              className={cn(
                chip === "bar" ? "h-full flex-1 justify-start gap-1 border-0 bg-transparent px-2 text-[12px] font-normal text-muted-foreground hover:bg-transparent hover:text-foreground"
                  : chip && (swatch || chipLabel) ? "h-[25px] flex-none justify-between gap-1.5 border-control-edge bg-card px-2 text-[12px] font-semibold"
                  : chip ? "h-[25px] w-[130px] flex-none justify-between gap-1 border-control-edge bg-card px-2 text-[12px] font-medium"
                  : "h-10 flex-1 justify-between font-normal",
                !selected && "text-muted-foreground",
                invalid && "border-destructive",
              )}
            >
              {/* Hidden from the name: labelledBy already says it, and "Label Label Select" reads twice. */}
              {chip && chipLabel && !swatch ? <span aria-hidden="true" className="font-normal text-muted-foreground">{chipLabel}</span> : null}
              {chip && swatch && selected ? <span aria-hidden="true" className="size-2.5 shrink-0 border border-foreground" style={{ backgroundColor: swatch }} /> : null}
              <span className="truncate">{selected ? selected.label : searchPlaceholder}</span>
              {chip && required && !selected ? <span aria-hidden="true" className="text-[10px] font-normal uppercase tracking-[0.06em] text-muted-foreground">required</span> : null}
              {chip === "bar" ? null : <ChevronsUpDown className={chip ? "size-3 shrink-0 opacity-60" : "size-4 shrink-0 opacity-50"} />}
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-labelledby={labelledBy} className="p-0">
            <Command shouldFilter={false}>
              <CommandInput value={query} onValueChange={setQuery} placeholder={searchPlaceholder} />
              <CommandList>
                {matches.length === 0 && !canCreate && !canDetail ? (
                  <CommandEmpty>
                    {emptyHint ??
                      (options.length === 0
                        ? resource === null
                          ? "Nothing here yet."
                          : "Nothing here yet — type a name to create one."
                        : "No match.")}
                  </CommandEmpty>
                ) : null}
                {matches.length > 0 ? (
                  <CommandGroup>
                    {matches.map((option) => (
                      <CommandItem
                        key={option.value}
                        value={String(option.value)}
                        onSelect={() => {
                          onChange(option.value === value ? null : option.value);
                          setOpen(false);
                          setQuery("");
                        }}
                      >
                        <Check className={cn("size-4", option.value === value ? "opacity-100" : "opacity-0")} />
                        <span className="truncate">{option.label}</span>
                        {option.hint ? (
                          <span className="ml-auto truncate text-xs text-muted-foreground">{option.hint}</span>
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}
                {canCreate || canDetail ? (
                  <>
                    {matches.length > 0 ? <CommandSeparator /> : null}
                    <CommandGroup>
                      {canCreate ? (
                        <CommandItem value="__create__" onSelect={create} disabled={creating}>
                          {creating ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Plus className="size-4 text-primary" />
                          )}
                          <span className="truncate">
                            Create <span className="font-medium text-foreground">{query.trim()}</span>
                          </span>
                        </CommandItem>
                      ) : null}
                      {canDetail ? (
                        <CommandItem
                          value="__details__"
                          onSelect={() => {
                            setOpen(false);
                            setDetailing(true);
                          }}
                        >
                          <Plus className="size-4 text-primary" />
                          <span className="truncate">
                            {resource === null ? "Add a new mashbill" : "Create with details"}
                            {query.trim() && resource !== null ? (
                              <>
                                {" "}
                                <span className="font-medium text-foreground">{query.trim()}</span>…
                              </>
                            ) : null}
                          </span>
                        </CommandItem>
                      ) : null}
                    </CommandGroup>
                  </>
                ) : null}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        {selected && !chip ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(null)}
            aria-label="Clear selection"
            className="shrink-0"
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {detailed !== null ? (
        <CreateWithDetailsDialog
          resource={detailed}
          open={detailing}
          onOpenChange={setDetailing}
          initialName={query}
          defaultCompanyId={defaultCompanyId}
          {...(defaultCountry ? { defaultCountry } : {})}
          {...(detailNoun ? { noun: detailNoun } : {})}
          {...(detailKind ? { kind: detailKind } : {})}
          {...(detailCategory ? { category: detailCategory } : {})}
          onCreated={(option) => {
            onOptionCreated(option);
            onChange(option.value);
            setQuery("");
          }}
        />
      ) : null}
    </div>
  );
}
