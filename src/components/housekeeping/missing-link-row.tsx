"use client";

import * as React from "react";
import { acceptSuggestionAction, labelPickerAction, saveLinkChoiceAction, type PickerData } from "@/app/(app)/housekeeping/missing-link-actions";
import { leaveBlankAction } from "@/app/(app)/housekeeping/missing-actions";
import { DistilleryPicker, MashbillPicker, type LabelLinks } from "@/components/expressions/label-link-pickers";
import { useSectionNotices } from "@/components/housekeeping/section-notices";
import { Button } from "@/components/ui/button";
import type { FieldGroup } from "@/db/schema";
import type { ActionResult, Option } from "@/lib/admin/types";
import type { MissingRow } from "@/lib/housekeeping/missing-queries";

type Field = "mashbill" | "distillery";

/**
 * Only one Choose another panel is open at a time: two pickers on the page would give their controls the same ids (a picker's ids come
 * from the row it holds, not the label), and a click on one's Inferred text would tick the other's box.
 */
const OPEN_EVENT = "missing-link-panel-open";

/**
 * A label with no mashbill, or no distillery. When the brand's other labels agree, the row says so and Accept links their value
 * (as an inferred distillery or mashbill link); where they do not, or too few have one, it says that and offers only the label form's own
 * picker. Nothing is saved without a click. A saved row leaves the list when the page refreshes, so what happened is reported in
 * the section's notice list, where it survives that.
 */
export function MissingLinkRowView({ field, row }: { field: Field; row: MissingRow }) {
  const { add } = useSectionNotices();
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [choosing, setChoosing] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const thing = field === "distillery" ? "distillery" : "mashbill";
  const panelKey = `${row.id}-${field}`;
  React.useEffect(() => {
    const closeIfOther = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== panelKey) setChoosing(false);
    };
    window.addEventListener(OPEN_EVENT, closeIfOther);
    return () => window.removeEventListener(OPEN_EVENT, closeIfOther);
  }, [panelKey]);

  /** The first button of the row below, found now: the refresh that follows a save removes this row but not that one. */
  const nextButton = () => rowRef.current?.nextElementSibling?.querySelector<HTMLElement>("button") ?? rowRef.current?.closest("section")?.querySelector<HTMLElement>("h2") ?? null;

  const report = React.useCallback(
    (result: ActionResult, next: HTMLElement | null) => {
      if (result.ok) {
        setError(null);
        if (result.message) add(result.message);
        if (next && !next.matches("button")) next.tabIndex = -1;
        next?.focus();
      } else {
        setError(result.error);
      }
    },
    [add],
  );

  function accept() {
    setError(null);
    const next = nextButton();
    startTransition(async () => report(await acceptSuggestionAction({ field, id: row.id, name: row.name }), next));
  }

  function leave() {
    setError(null);
    const next = nextButton();
    startTransition(async () => report(await leaveBlankAction({ tab: "labels", field, id: row.id, name: row.name }), next));
  }

  const key = `${row.id}-${field}`;
  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={`${row.name}: no ${thing}`}
      className="grid gap-x-5 gap-y-2 border border-b-0 border-border bg-card px-4 py-3 last:border-b sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
    >
      <div className="min-w-0">
        <p className="break-words font-semibold">{row.name}</p>
        <p className="text-xs text-muted-foreground">{row.meta}</p>
        {row.suggestion ? (
          <p id={`${key}-evidence`} className="mt-1 text-sm">
            {row.suggestion.evidence}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {row.suggestion?.accept ? (
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={accept} aria-describedby={`${key}-evidence`}>
            Accept
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" disabled={pending} aria-expanded={choosing} onClick={() => {
            if (!choosing) window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: panelKey }));
            setChoosing(!choosing);
          }}>
          Choose another
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={leave}>
          Leave blank
        </Button>
      </div>
      {choosing ? (
        <div className="border-t border-border pt-3 sm:col-span-2">
          <LinkPickerPanel field={field} row={row} onError={setError} onSaved={(result) => report(result, nextButton())} />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The label form's own picker for this label, loaded when opened. The picks are collected and saved once, with Save: a blend, a
 * share or the Inferred tick takes several changes, and the first save would fill the pill and take the row away.
 */
function LinkPickerPanel({ field, row, onError, onSaved }: { field: Field; row: MissingRow; onError: (message: string | null) => void; onSaved: (result: ActionResult) => void }) {
  const [data, setData] = React.useState<PickerData | null>(null);
  const [options, setOptions] = React.useState<Option[]>([]);
  const [links, setLinks] = React.useState<LabelLinks | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [saving, startSaving] = React.useTransition();

  React.useEffect(() => {
    let cancelled = false;
    labelPickerAction({ field, id: row.id })
      .then((loaded) => {
        if (cancelled) return;
        if (!loaded) return setFailed(true);
        setData(loaded);
        setOptions(loaded.options);
        setLinks(loaded.links);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [field, row.id]);

  const apply = (next: LabelLinks) => {
    setLinks(next);
    onError(null);
  };
  const chosen = links ? (field === "distillery" ? links.distilleries : links.mashbills) : [];
  const save = () => {
    if (!links) return;
    onError(null);
    startSaving(async () => onSaved(await saveLinkChoiceAction({ field, id: row.id, name: row.name, rows: chosen })));
  };
  const created = (option: Option) => setOptions((current) => (current.some((item) => item.value === option.value) ? current : [...current, option]));

  if (failed) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Could not read this label’s {field}. Close this and try again.
      </p>
    );
  }
  if (!data || !links) return <p className="text-sm text-muted-foreground">Reading {field}…</p>;
  return (
    <div className="flex flex-col gap-3" aria-busy={saving}>
      <p className="text-sm text-muted-foreground">Choose, then Save. Nothing is saved until you do.</p>
      {field === "distillery" ? (
        <DistilleryPicker fieldGroup={data.fieldGroup as FieldGroup} kind={data.kind} options={options} links={links} changeLinks={apply} onOptionCreated={created} />
      ) : (
        <MashbillPicker
          fieldGroup={data.fieldGroup as FieldGroup}
          kind={data.kind}
          singleMalt={data.singleMalt}
          categoryName={data.categoryName}
          mashbillCategory={data.mashbillCategory}
          options={options}
          links={links}
          onLinksChange={apply}
          onOptionCreated={created}
        />
      )}
      <div>
        <Button type="button" variant="outline" size="sm" disabled={saving || chosen.length === 0} onClick={save}>
          {saving ? "Saving…" : `Save ${field}`}
        </Button>
      </div>
    </div>
  );
}
