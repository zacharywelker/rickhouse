"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowDown, ArrowUp, ChevronsUpDown, Loader2, Lock, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { deleteResourceAction } from "@/app/(app)/admin/actions";
import { filterAdminRows } from "@/lib/admin/search";
import { adminSortQuery, sortAdminRows, type AdminSort } from "@/lib/admin/sort";
import type { AdminRow, CellValue, ColumnSpec, FieldSpec, Option } from "@/lib/admin/types";
import { isPinnable } from "@/lib/map/pinnable";
import { placePrecision, type Precision } from "@/lib/map/precision";
import { EntityDialog, hasPopup } from "./entity-dialog";
import { PlaceFilter } from "./place-filter";
import { ResourceForm } from "./resource-form";

/** The data sheet's table head (as the Add bottle sheet's "Distilled by" table): small caps over an ink rule, no box. */
const SHEET_HEAD = "h-auto border-b border-foreground px-0 pb-1 pr-3 text-[10px] font-normal tracking-[0.06em]";

type Props = {
  resourceKey: string;
  label: string;
  singular: string;
  fields: FieldSpec[];
  columns: ColumnSpec[];
  rows: AdminRow[];
  /** From the URL; null keeps the order the registry lists them in. */
  sort: AdminSort | null;
  options: Record<string, Option[]>;
  /** Shown but not editable: categories, for anyone but an admin. */
  readOnly?: boolean;
  /** Shown between the heading and the table: a map above the lists that have places. */
  before?: React.ReactNode;
};

function Cell({ value }: { value: CellValue }) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground">—</span>;
  }
  if (typeof value === "boolean") {
    return <span className="text-muted-foreground">{value ? "Yes" : "No"}</span>;
  }
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) {
    return (
      <span className="inline-flex items-center gap-2">
        <span className="size-3.5 rounded-full border border-border" style={{ backgroundColor: value }} />
        <span className="tabular-nums">{value}</span>
      </span>
    );
  }
  return <>{value}</>;
}

/** A column header that sorts by it: a new column starts ascending, the active one flips. */
function SortLink({ resourceKey, column, sort }: { resourceKey: string; column: ColumnSpec; sort: AdminSort | null }) {
  const active = sort?.key === column.key;
  return (
    <Link
      href={`/admin/${resourceKey}${adminSortQuery(sort, column.key)}` as Route}
      // Sorting is a view change, not a new page to scroll back up from.
      scroll={false}
      replace
      className={cn("-mx-1 inline-flex items-center gap-1 px-1 py-0.5 hover:text-foreground", active && "text-primary")}
    >
      {/* Not aria-label: that would also label the form field of the same name. */}
      <span className="sr-only">Sort by </span>
      {column.label}
      {active ? (
        sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />
      ) : (
        <ChevronsUpDown className="size-3 opacity-40" />
      )}
    </Link>
  );
}

export function ResourceView({
  resourceKey,
  label,
  singular,
  fields,
  columns,
  rows,
  sort,
  options,
  readOnly = false,
  before,
}: Props) {
  const [query, setQuery] = React.useState("");
  const sorted = React.useMemo(() => sortAdminRows(rows, sort), [rows, sort]);
  const [precision, setPrecision] = React.useState<Precision | "all">("all");
  const places = React.useMemo(() => {
    if (!isPinnable(resourceKey)) return null;

    const counts = { all: sorted.length, city: 0, state: 0, country: 0, none: 0 };
    const byPrecision: Record<Precision, AdminRow[]> = { city: [], state: [], country: [], none: [] };
    for (const row of sorted) {
      const { city, state, country, isOnline } = row.values;
      const kind = placePrecision({
        city: typeof city === "string" ? city : null,
        state: typeof state === "string" ? state : null,
        country: typeof country === "string" ? country : null,
      }, { resource: resourceKey, online: isOnline === true });
      counts[kind]++;
      byPrecision[kind].push(row);
    }
    return { counts, byPrecision };
  }, [resourceKey, sorted]);
  const selected = places && precision !== "all" ? places.byPrecision[precision] : sorted;
  const shown = React.useMemo(() => filterAdminRows(selected, columns, query), [selected, columns, query]);
  const searching = query.trim() !== "";
  const filtering = searching || (places !== null && precision !== "all");
  // `null` means the create form; a row means edit. `undefined` means closed.
  const [editing, setEditing] = React.useState<AdminRow | null | undefined>(undefined);
  const [deleting, setDeleting] = React.useState<AdminRow | null>(null);
  const [deletePending, setDeletePending] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const close = React.useCallback(() => setEditing(undefined), []);

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    setDeleteError(null);
    const result = await deleteResourceAction(resourceKey, deleting.id);
    setDeletePending(false);
    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="page-title">{label}</h1>
        </div>
        {readOnly ? (
          <p className="max-w-xs text-sm text-muted-foreground">Shared by everyone here; an admin looks after these.</p>
        ) : (
          <Button onClick={() => setEditing(null)}>
            Add {singular.toLowerCase()}
          </Button>
        )}
      </div>

      {before}

      {rows.length === 0 ? (
        <div className="border border-dashed border-border p-10 text-center">
          <p className="text-lg">No {label.toLowerCase()} yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Add the first one now, or let it appear here the moment you create one inline from a bottle form.
          </p>
          {readOnly ? null : (
            <Button className="mt-4" onClick={() => setEditing(null)}>
                Add {singular.toLowerCase()}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${label.toLowerCase()}`}
              aria-label={`Search ${label.toLowerCase()}`}
              className="h-8 max-w-xs text-xs"
            />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {filtering ? `${shown.length} of ${rows.length}` : `${rows.length} ${label.toLowerCase()}`}
            </p>
          </div>
          {places ? <PlaceFilter value={precision} counts={places.counts} onChange={setPrecision} /> : null}
          {filtering && shown.length === 0 ? (
            <p className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              {searching
                ? <>No {label.toLowerCase()} match &ldquo;{query.trim()}&rdquo;.</>
                : <>No {label.toLowerCase()} in this place filter.</>}
            </p>
          ) : null}
        <div>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((column) => (
                  <TableHead
                    key={column.key}
                    aria-sort={sort?.key === column.key ? (sort.desc ? "descending" : "ascending") : undefined}
                    className={cn(SHEET_HEAD, column.numeric && "text-right", column.secondary && "hidden sm:table-cell")}
                  >
                    <SortLink resourceKey={resourceKey} column={column} sort={sort} />
                  </TableHead>
                ))}
                <TableHead className={cn(SHEET_HEAD, "w-24 pr-0 text-right")}>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row) => (
                <TableRow key={row.id}>
                  {columns.map((column, index) => (
                    <TableCell
                      key={column.key}
                      className={cn(
                        "px-0 py-2 pr-3",
                        column.numeric && "text-right tabular-nums",
                        column.secondary && "hidden sm:table-cell",
                        index === 0 && "font-medium",
                      )}
                    >
                      {index === 0 && row.href ? (
                        <Link href={row.href as Route} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
                          <Cell value={row.cells[column.key] ?? null} />
                        </Link>
                      ) : (
                        <Cell value={row.cells[column.key] ?? null} />
                      )}
                    </TableCell>
                  ))}
                  <TableCell className="px-0 py-2 pr-0 text-right">
                    <div className={cn("flex min-h-8 items-center justify-end gap-2", readOnly && "hidden")}>
                      {row.locked ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground" title={row.locked.reason}>
                          <Lock className="size-3.5" aria-hidden="true" />
                          {row.locked.tag}
                          <span className="sr-only">: {row.locked.reason}</span>
                        </span>
                      ) : null}
                      <div className="flex gap-1">
                      {row.locked ? null : (
                        <Button variant="ghost" size="sm" onClick={() => setEditing(row)} aria-label={`Edit ${String(row.cells.name ?? "")}`} title={`Edit ${String(row.cells.name ?? "")}`}>
                          <Pencil className="size-4" />
                        </Button>
                      )}
                      {row.locked && !row.locked.allowDelete ? null : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleting(row);
                          }}
                          aria-label={`Delete ${String(row.cells.name ?? "")}`}
                          title={`Delete ${String(row.cells.name ?? "")}`}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </div>
      )}

      {hasPopup(resourceKey) ? (
        <EntityDialog
          resource={resourceKey}
          open={editing !== undefined}
          onOpenChange={(open) => !open && close()}
          {...(editing ? { recordId: editing.id, row: editing } : {})}
        />
      ) : null}

      <Dialog open={editing !== undefined && !hasPopup(resourceKey)} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit ${singular.toLowerCase()}` : `Add ${singular.toLowerCase()}`}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? "Changes apply everywhere this is linked."
                : `New ${label.toLowerCase()} are available immediately from every picker.`}
            </DialogDescription>
          </DialogHeader>
          {editing !== undefined ? (
            <ResourceForm
              // Remounts between rows so the form state starts from the right row.
              key={editing ? `edit-${editing.id}` : "create"}
              resourceKey={resourceKey}
              singular={singular}
              fields={fields}
              options={options}
              row={editing}
              onSaved={close}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this {singular.toLowerCase()}?</DialogTitle>
            <DialogDescription>
              {deleting?.deleteBlockedBy
                ? `${deleting.deleteBlockedBy}. Deleting is blocked until those are pointed somewhere else.`
                : "This cannot be undone. Anything linked to it keeps existing, but loses the link."}
            </DialogDescription>
          </DialogHeader>
          <div className="px-6 py-4">
            <p className="font-medium">{String(deleting?.cells.name ?? "")}</p>
            {deleteError ? (
              <p role="alert" className="mt-3 border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {deleteError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={deletePending}>
                Keep it
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDelete}
              disabled={deletePending || deleting?.deleteBlockedBy !== undefined}
            >
              {deletePending ? <Loader2 className="size-4 animate-spin" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
