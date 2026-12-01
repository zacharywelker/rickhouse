"use client";

import * as React from "react";
import { fixMissingAction, leaveBlankAction } from "@/app/(app)/housekeeping/missing-actions";
import { useSectionNotices } from "@/components/housekeeping/section-notices";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/admin/types";
import { registryKind, type MissingField, type MissingTab } from "@/lib/housekeeping/missing-rules";
import type { MissingRow } from "@/lib/housekeeping/missing-queries";

/** The finish types a person can choose; "Other" is the thing being fixed, left as it is with "Leave as Other". */
const FINISH_CHOICES = ["wood", "wine", "fortified", "beer", "spirit"] as const;
const CHOICE_LABELS: Record<(typeof FINISH_CHOICES)[number], string> = { wood: "Wood", wine: "Wine", fortified: "Fortified", beer: "Beer", spirit: "Spirit" };

const LEAVE_LABELS: Record<string, string> = { "finishes:type": "Leave as Other" };

/**
 * One record that lacks something, and the small form that fixes it. Enter in a box saves and moves focus to the next
 * row's first box, so a run of fixes is a run of keystrokes. A finished row leaves the list when the page refreshes; what
 * happened is reported in the notice list above the rows, where it survives that.
 */
export function MissingRowView({ tab, field, row }: { tab: MissingTab; field: MissingField; row: MissingRow }) {
  const { add } = useSectionNotices();
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const kind = tab === "distilleries" && field === "registry" ? registryKind(row.country) : null;

  /** The first box of the row below, found now: the refresh that follows a save removes this row but not that one. */
  const nextBox = () =>
    rowRef.current?.nextElementSibling?.querySelector<HTMLElement>("input, select") ??
    // The last row: keep focus in the section, on its heading, instead of letting it fall to the page when the row leaves.
    rowRef.current?.closest("section")?.querySelector<HTMLElement>("h2") ??
    null;

  const report = React.useCallback(
    (result: ActionResult, next: HTMLElement | null) => {
      if (result.ok) {
        setError(null);
        if (result.message) add(result.message);
        if (next && !next.matches("input, select")) next.tabIndex = -1;
        next?.focus();
      } else {
        setError(result.error);
      }
    },
    [add],
  );

  function save(values: Record<string, unknown>) {
    setError(null);
    const next = nextBox();
    startTransition(async () => report(await fixMissingAction({ tab, field, id: row.id, name: row.name, values }), next));
  }

  function leave() {
    setError(null);
    const next = nextBox();
    startTransition(async () => report(await leaveBlankAction({ tab, field, id: row.id, name: row.name }), next));
  }

  const key = `${row.id}-${field}`;
  const place = tab === "distilleries" || tab === "stores";

  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={`${row.name}: ${field === "registry" ? "no DSP or NOM number" : field === "type" ? "type not set" : "no location"}`}
      className="grid gap-x-5 gap-y-2 border border-b-0 border-border bg-card px-4 py-3 last:border-b sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
    >
      <div className="min-w-0">
        <p className="break-words font-semibold">{row.name}</p>
        <p className="text-xs text-muted-foreground">{row.meta}</p>
      </div>
      <form
        className="flex flex-wrap items-center gap-2 sm:justify-end"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          save(Object.fromEntries([...data.entries()].map(([name, value]) => [name, String(value)])));
        }}
      >
        {field === "location" && place ? (
          <>
            <Input name="city" aria-label={`City for ${row.name}`} placeholder="City" autoComplete="off" aria-describedby={error ? `${key}-error` : undefined} className="h-8 w-36 text-sm" />
            <Input name="state" aria-label={`State for ${row.name}`} placeholder="State" autoComplete="off" aria-describedby={error ? `${key}-error` : undefined} className="h-8 w-28 text-sm" />
          </>
        ) : null}
        {field === "registry" && kind ? (
          <Input name="number" aria-label={`${kind} number for ${row.name}`} placeholder={`${kind} number`} autoComplete="off" aria-describedby={error ? `${key}-error` : undefined} className="h-8 w-44 text-sm tabular-nums" />
        ) : null}
        {field === "type" ? (
          <select
            id={`finish-type-${key}`}
            name="finishType"
            aria-label={`Type for ${row.name}`}
            defaultValue=""
            aria-describedby={error ? `${key}-error` : undefined}
            // Enter does not submit from a select by itself; a chosen type plus Enter saves, like every other row.
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.currentTarget.value) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            className="h-8 border border-border bg-transparent px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="" disabled>
              Choose a type
            </option>
            {FINISH_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {CHOICE_LABELS[choice]}
              </option>
            ))}
          </select>
        ) : null}
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          Save
        </Button>
        {tab === "stores" && field === "location" ? (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => save({ isOnline: true })}>
            It’s online
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={leave}>
          {LEAVE_LABELS[`${tab}:${field}`] ?? "Leave blank"}
        </Button>
      </form>
      {error ? (
        <p id={`${key}-error`} role="alert" className="text-sm text-destructive sm:col-span-2">
          {error}
        </p>
      ) : null}
    </div>
  );
}
