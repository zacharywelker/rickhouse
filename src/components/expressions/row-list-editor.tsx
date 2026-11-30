"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ProofAbvFields } from "./proof-abv-field";
import { withStatementAge } from "@/lib/expressions/whiskey-age";
import { ADD_CHIP, BARE_INPUT, CHIP, CHIP_LABEL } from "@/components/sheet/chip-styles";

/** Input widths inside a row's chips in the data-sheet look, by column. */
const SHEET_WIDTHS: Record<string, string> = { name: "w-[140px]", year: "w-[36px]", yearFrom: "w-[40px]", yearTo: "w-[40px]", ageYears: "w-[22px]", ageMonths: "w-[22px]", ageDays: "w-[22px]", ageStatement: "w-[84px]", msrp: "w-[50px]" };

export type RowColumn = {
  key: string;
  /** "proofAbv" renders the app's linked Proof / ABV pair for this key. */
  kind?: "text" | "proofAbv";
  label: string;
  placeholder?: string;
  inputMode?: "numeric" | "decimal" | "text";
  /** Native validation, so the browser stops a bad value before it is serialised. */
  pattern?: string;
  title?: string;
  /** Tailwind width for the column on wide screens; the name column grows. */
  className?: string;
};

type Row = Record<string, string> & { _id: string };

/**
 * A short list of rows behind a "+" button: nothing but the button until a row
 * is added, then one labelled box per column. Submits as one hidden field,
 * serialised by `toText`, so the server reads exactly what it read from the
 * old textarea.
 */
export function RowListEditor({
  name,
  idPrefix,
  addLabel,
  columns,
  initialRows,
  toText,
  error,
  removeWarning,
  onChange,
  validateChange,
  savesAtOnce,
  sheet = false,
  sheetBreakAfter,
}: {
  /** The data-sheet look: each row is a line of chips (a label and a dotted-underline input each), the add button a dashed chip. */
  sheet?: boolean;
  /** With `sheet`: the column after which a narrow row breaks. Everything up to it is one group and the rest another, so a row is one line when it fits and two tidy ones when it does not. */
  sheetBreakAfter?: string;
  name: string;
  idPrefix: string;
  addLabel: string;
  columns: RowColumn[];
  initialRows: Array<Record<string, string>>;
  toText: (rows: Array<Record<string, string>>) => string;
  error?: string;
  /** What removing this row would lose, asked about first; null removes it at once. */
  removeWarning?: (row: Record<string, string>) => string | null;
  /** Called with the rows that have a name each time they change (not on the first render): for a place that saves as it goes, instead of waiting for a form to be submitted. */
  onChange?: (rows: Array<Record<string, string>>) => void;
  validateChange?: (rows: Array<Record<string, string>>) => string | null;
  /** The editor is not in a form that is saved later, so what a removal says does not promise that. */
  savesAtOnce?: boolean;
}) {
  // Loaded rows are numbered by position, so server and client render the
  // same ids; added rows continue the count.
  const [rows, setRows] = React.useState<Row[]>(() => initialRows.map((row, i) => ({ ...row, _id: String(i) })));
  const nextId = React.useRef(initialRows.length);
  const [namedRows, setNamedRows] = React.useState(() => new Set(initialRows.flatMap((row, i) => row[columns[0]!.key]?.trim() ? [String(i)] : [])));
  // Only a row added with the button takes focus, not the ones loaded with the page.
  const [addedId, setAddedId] = React.useState<string | null>(null);

  // Enter moves down a column, like a spreadsheet; a new row's cell is focused once it renders.
  const container = React.useRef<HTMLDivElement>(null);
  const pendingFocus = React.useRef<{ rowId: string; cell: number } | null>(null);
  React.useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    const rowEl = container.current?.querySelector(`[data-row-id="${pending.rowId}"]`);
    rowEl?.querySelectorAll<HTMLInputElement>("input:not([type=hidden])")[pending.cell]?.focus();
  }, [rows]);

  const onEnter = (event: React.KeyboardEvent<HTMLDivElement>, rowId: string) => {
    const target = event.target;
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !(target instanceof HTMLInputElement)) return;
    // Enter here moves to the next row; it never saves the label.
    event.preventDefault();
    const rowEl = event.currentTarget;
    const cell = Array.from(rowEl.querySelectorAll<HTMLInputElement>("input:not([type=hidden])")).indexOf(target);
    if (cell < 0) return;
    const nextEl = rowEl.nextElementSibling;
    const nextRow = nextEl instanceof HTMLElement ? nextEl.dataset.rowId : undefined;
    if (nextRow !== undefined) {
      nextEl!.querySelectorAll<HTMLInputElement>("input:not([type=hidden])")[cell]?.focus();
      return;
    }
    // On the last row, only add another once this one has a name.
    const current = rows.find((r) => r._id === rowId);
    if (!current || (current[columns[0]!.key] ?? "").trim() === "") return;
    const row: Row = { _id: String(nextId.current++) };
    pendingFocus.current = { rowId: row._id, cell };
    setRows((prev) => [...prev, row]);
  };

  const [confirming, setConfirming] = React.useState<{ id: string; message: string } | null>(null);
  const remove = (id: string) => setRows((prev) => prev.filter((r) => r._id !== id));

  const nameKey = columns[0]!.key;
  const set = (id: string, key: string, value: string) => {
    if (savesAtOnce && key === nameKey && value.trim()) {
      setNamedRows((prev) => prev.has(id) ? prev : new Set(prev).add(id));
    }
    setRows((prev) => prev.map((row) => (row._id === id ? withStatementAge(row, { ...row, [key]: value }, key) as Row : row)));
  };

  // Rows with no name are left out rather than failing the whole save.
  const filled = rows.filter((row) => (row[nameKey] ?? "").trim() !== "");
  const changeError = savesAtOnce && rows.some((row) => namedRows.has(row._id) && !row[nameKey]?.trim())
    ? "Enter a name or use Remove to delete the row."
    : validateChange?.(filled) ?? null;
  const lastRows = React.useRef(rows);
  const latestOnChange = React.useRef(onChange);
  React.useEffect(() => {
    latestOnChange.current = onChange;
  });
  React.useEffect(() => {
    if (lastRows.current === rows) return;
    lastRows.current = rows;
    if (changeError === null) {
      latestOnChange.current?.(filled.map(({ _id: _ignored, ...rest }) => rest));
    }
    // Only when the rows change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  return (
    <div ref={container} className="flex flex-col gap-2">
      <input type="hidden" name={name} value={toText(filled)} />
      {changeError ? <p role="alert" className="text-xs text-destructive">{changeError}</p> : null}
      {rows.map((row, index) => sheet ? (
        <div key={row._id} data-row-id={row._id} onKeyDown={(event) => onEnter(event, row._id)} className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 border-b border-border py-1.5 first:pt-0">
          {(() => {
            const breakAt = sheetBreakAfter ? columns.findIndex((column) => column.key === sheetBreakAfter) + 1 : 0;
            const cell = (column: RowColumn) => {
              const id = `${idPrefix}-${row._id}-${column.key}`;
              if (column.kind === "proofAbv") {
                return <ProofAbvFields key={column.key} idPrefix={`${idPrefix}-${row._id}`} value={row[column.key] ?? ""} onChange={(next) => set(row._id, column.key, String(next ?? ""))} name={null} hint={false} chip narrow />;
              }
              return (
                <label key={column.key} className={CHIP}>
                  <span className={CHIP_LABEL}>{column.label}</span>
                  <input
                    id={id} autoFocus={column.key === columns[0]!.key && row._id === addedId} value={row[column.key] ?? ""}
                    onChange={(event) => set(row._id, column.key, event.target.value)}
                    // Examples on the first row only; repeated, they read as values.
                    placeholder={index === 0 ? column.placeholder : undefined} inputMode={column.inputMode} pattern={column.pattern} title={column.title}
                    aria-invalid={error ? true : undefined} className={cn(BARE_INPUT, SHEET_WIDTHS[column.key] ?? "w-[70px]")}
                  />
                </label>
              );
            };
            const removeButton = (
              <button
                key="remove" type="button" tabIndex={-1} aria-label={`Remove ${row[columns[0]!.key] || "this row"}`}
                onClick={() => {
                  const message = removeWarning?.(row) ?? null;
                  if (message) setConfirming({ id: row._id, message });
                  else remove(row._id);
                }}
                className="inline-flex size-[25px] items-center justify-center border border-dashed border-foreground text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3" />
              </button>
            );
            if (breakAt === 0 || breakAt >= columns.length) return <>{columns.map(cell)}{removeButton}</>;
            return (
              <>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">{columns.slice(0, breakAt).map(cell)}</div>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">{columns.slice(breakAt).map(cell)}{removeButton}</div>
              </>
            );
          })()}
        </div>
      ) : (
        <div
          key={row._id}
          data-row-id={row._id}
          onKeyDown={(event) => onEnter(event, row._id)}
          className={cn("flex items-end gap-2", index > 0 && "border-t border-border pt-3 sm:border-0 sm:pt-0")}
        >
          <div className="grid flex-1 grid-cols-2 gap-2 sm:flex sm:items-end">
            {columns.map((column, c) => {
              const id = `${idPrefix}-${row._id}-${column.key}`;
              if (column.kind === "proofAbv") {
                return (
                  <ProofAbvFields
                    key={column.key}
                    idPrefix={`${idPrefix}-${row._id}`}
                    value={row[column.key] ?? ""}
                    onChange={(next) => set(row._id, column.key, String(next ?? ""))}
                    name={null}
                    hint={false}
                    className={cn("gap-1", column.className)}
                    labelClassName={cn("text-xs font-normal text-muted-foreground", index > 0 && "sm:sr-only")}
                  />
                );
              }
              return (
                <div key={column.key} className={cn("flex flex-col gap-1", c === 0 ? "col-span-2 sm:flex-1" : column.className)}>
                  {/* Labels on the first row only; later rows line up beneath them. */}
                  <label htmlFor={id} className={cn("text-xs text-muted-foreground", index > 0 && "sm:sr-only")}>
                    {column.label}
                  </label>
                  <Input
                    id={id}
                    autoFocus={c === 0 && row._id === addedId}
                    value={row[column.key] ?? ""}
                    onChange={(event) => set(row._id, column.key, event.target.value)}
                    // Examples on the first row only; repeated, they read as values.
                    placeholder={index === 0 ? column.placeholder : undefined}
                    inputMode={column.inputMode}
                    pattern={column.pattern}
                    title={column.title}
                    aria-invalid={error ? true : undefined}
                  />
                </div>
              );
            })}
          </div>
          <Button
            type="button"
            variant="ghost"
            className="px-2 text-muted-foreground"
            // Tab runs across the cells and on to the next row, not through the remove buttons.
            tabIndex={-1}
            aria-label={`Remove ${row[columns[0]!.key] || "this row"}`}
            onClick={() => {
              const message = removeWarning?.(row) ?? null;
              if (message) setConfirming({ id: row._id, message });
              else remove(row._id);
            }}
          >
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <div>
        {sheet ? (
          <button
            type="button" aria-label={addLabel} className={ADD_CHIP}
            onClick={() => {
              const row: Row = { _id: String(nextId.current++) };
              setRows((prev) => [...prev, row]);
              setAddedId(row._id);
            }}
          >
            + {addLabel}
          </button>
        ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 text-muted-foreground"
          onClick={() => {
            const row: Row = { _id: String(nextId.current++) };
            setRows((prev) => [...prev, row]);
            setAddedId(row._id);
          }}
        >
          <Plus className="size-4" />
          {addLabel}
        </Button>
        )}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <Dialog open={confirming !== null} onOpenChange={(open) => (open ? null : setConfirming(null))}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Remove this?</DialogTitle>
            <DialogDescription>{confirming?.message} {savesAtOnce ? "This is saved as soon as you remove it." : "Nothing changes until you save."}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Keep it
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (confirming) remove(confirming.id);
                setConfirming(null);
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
