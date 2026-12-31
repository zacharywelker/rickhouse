"use client";

import * as React from "react";
import Link from "next/link";
import { SheetRow } from "@/components/sheet/sheet-row";
import { Button } from "@/components/ui/button";
import { Inferred } from "@/components/ui/inferred";
import { formatSize } from "@/lib/expressions/sizes";
import { formatNumeric } from "@/lib/utils";
import type { CatalogLabel } from "@/lib/expressions/catalog";

function MashbillNames({ mashbills }: { mashbills: CatalogLabel["mashbills"] }) {
  return (
    <>
      {mashbills.map((m, i) => (
        <React.Fragment key={`${m.name}-${i}`}>{i > 0 ? "; " : null}{m.inferred ? <Inferred>{m.name}</Inferred> : m.name}</React.Fragment>
      ))}
    </>
  );
}

/** A chosen label, read back so you can see it is the right one before going on. */
export function ChosenLabel({
  label,
  editing,
  onChange,
  onEdit,
  onStopEditing,
  sheet = false,
  summaryOnly = false,
}: {
  sheet?: boolean;
  /** Edit mode: the zone header has the buttons and says how many bottles share the label, so this is the summary alone. */
  summaryOnly?: boolean;
  label: CatalogLabel;
  editing: boolean;
  onChange?: () => void;
  onEdit?: () => void;
  onStopEditing?: () => void;
}) {
  const specs = [
    label.category,
    label.proof ? `${formatNumeric(label.proof)} proof` : null,
    label.age,
    formatSize(label.sizeMl),
  ].filter(Boolean);

  if (sheet) {
    // The data-sheet look: the same rows as the form below it, read only. The label's name, its specs as chips, the buttons as chips.
    const readChip = "inline-flex h-[25px] items-center whitespace-nowrap border border-foreground bg-card px-2 text-[12px] leading-none";
    const buttonChip = "inline-flex h-[25px] items-center whitespace-nowrap border border-foreground bg-card px-2 text-[12px] font-semibold leading-none hover:bg-foreground hover:text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    return (
      <div className="flex flex-col border-t-2 border-foreground pt-2">
        <SheetRow label="Label">
          <span className="text-[13px] font-semibold">{label.brand} {label.name}</span>
          {specs.map((spec) => <span key={String(spec)} className={readChip}>{spec}</span>)}
          {summaryOnly ? null : (
            <span className="ml-auto flex flex-wrap gap-1.5">
              <button type="button" className={buttonChip} onClick={editing ? onStopEditing : onEdit}>{editing ? "Keep the label as it was" : "Edit label details"}</button>
              <button type="button" className={buttonChip} onClick={onChange}>Choose another</button>
            </span>
          )}
        </SheetRow>
        {!editing && label.distilleries.length > 0 ? (
          <SheetRow label="Distilled by">
            <span className="text-[12px]">
              {label.distilleries.map((d, i) => (
                <React.Fragment key={d.name}>{i > 0 ? ", " : null}{d.inferred ? <Inferred>{d.name}</Inferred> : d.name}</React.Fragment>
              ))}
            </span>
          </SheetRow>
        ) : null}
        {!editing && label.mashbills.length > 0 ? <SheetRow label="Mashbill"><span className="text-[12px]"><MashbillNames mashbills={label.mashbills} /></span></SheetRow> : null}
        {!editing && label.finishes.length > 0 ? <SheetRow label="Finish"><span className="text-[12px]">{label.finishes.join(", ")}</span></SheetRow> : null}
        {summaryOnly ? null : <p className="py-[7px] text-[12px] text-muted-foreground">
          {editing
            ? "Changes here are saved to the label with this bottle, and reach every bottle of it. "
            : label.bottles === 0
              ? "None of this label on your shelf yet. "
              : `You have ${label.bottles === 1 ? "1 bottle" : `${label.bottles} bottles`} of this. `}
          <Link href={`/expressions/${label.id}`} className="text-foreground underline underline-offset-2 hover:no-underline" target="_blank">Open the label</Link>
        </p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xl">
            {label.brand} <span className="text-accent">{label.name}</span>
          </p>
          <p className="text-sm text-muted-foreground">{specs.join(" · ")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={editing ? onStopEditing : onEdit}>
            {editing ? "Keep the label as it was" : "Edit label details"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onChange}>
            Choose another
          </Button>
        </div>
      </div>
      {!editing ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          {label.distilleries.length > 0 ? (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Distilleries</dt>
              <dd>
                {label.distilleries.map((d, i) => (
                  <React.Fragment key={d.name}>
                    {i > 0 ? ", " : null}
                    {d.inferred ? <Inferred>{d.name}</Inferred> : d.name}
                  </React.Fragment>
                ))}
              </dd>
            </div>
          ) : null}
          {label.mashbills.length > 0 ? (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Mashbills</dt>
              <dd><MashbillNames mashbills={label.mashbills} /></dd>
            </div>
          ) : null}
          {label.finishes.length > 0 ? (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Finishes</dt>
              <dd>{label.finishes.join(", ")}</dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Changes here are saved to the label with this bottle, and reach every bottle of it.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {label.bottles === 0
          ? "None of this label on your shelf yet."
          : `You have ${label.bottles === 1 ? "1 bottle" : `${label.bottles} bottles`} of this. `}
        <Link href={`/expressions/${label.id}`} className="text-primary underline underline-offset-2 hover:no-underline" target="_blank">
          Open the label
        </Link>
      </p>
    </div>
  );
}
