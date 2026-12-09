"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import type { Route } from "next";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsUpDown } from "lucide-react";
import { loadVintagesAction } from "@/app/(app)/expressions/vintage-actions";
import { cn } from "@/lib/utils";
import { useMoney } from "@/components/currency-context";
import { formatMsrpRange } from "@/lib/expressions/list-ranges";
import { paletteVar, type PaletteKey } from "@/lib/expressions/list-category";
import { foldAll, foldToggleLabel, toggleFold, unfoldFor, type FoldState } from "@/lib/expressions/list-model";
import { serialiseListState, type GapKind, type LabelListPage, type LabelListRow, type LabelListState, type ListSort } from "@/lib/expressions/list-types";
import type { VintageRow } from "@/lib/expressions/list-vintages";
import { GAP_LABELS } from "./label-list-filters";
import { JUMP_EVENT } from "./label-list-rail";

type VintageData = { rows: VintageRow[]; more: number };

const hrefFor = (id: number) => `/expressions/${id}` as Route;

/** The "Missing: Photo, MSRP · Add Them" line a Missing pill opens (spec 5.13). */
export function MissingLine({ id, gaps }: { id: number; gaps: GapKind[] }) {
  return (
    <p className="text-sm">
      {`Missing: ${gaps.map((g) => GAP_LABELS[g]).join(", ")}`}
      <span aria-hidden className="text-muted-foreground"> · </span>
      <Link href={hrefFor(id)} className="underline underline-offset-2">
        Add Them
      </Link>
    </p>
  );
}

/**
 * The panel is cream in both themes, so it carries its own text, border and card colours (the light theme's) instead of
 * inheriting the dark theme's light text, which would sit unreadably on cream.
 */
const PANEL_STYLE = {
  background: "var(--panel-warm)", colorScheme: "light",
  "--foreground": "#14213D", "--muted-foreground": "#4C5566", "--border": "#CBC9C2", "--card": "#FFF8E7",
} as React.CSSProperties;

/** The warm panel a vintages pill opens: up to four vintages, each with its own Details line (spec 5.14). No bottle information. */
export function VintagePanel({ id, total, data, categoryKey }: { id: number; total: number; data: VintageData | "loading"; categoryKey: PaletteKey }) {
  const money = useMoney();
  return (
    <div className="rounded-sm border border-border p-3 text-foreground" style={PANEL_STYLE}>
      <div className="mb-2 flex items-baseline justify-between text-xs font-medium uppercase tracking-wide">
        <span>{`Vintages · ${total}`}</span>
        <Link href={hrefFor(id)} className="normal-case underline underline-offset-2">
          Open Label Page ›
        </Link>
      </div>
      {data === "loading" ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {data !== "loading" ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.rows.map((v) => (
            <li key={v.id} className="flex gap-3">
              <span className="relative size-14 shrink-0 overflow-hidden border-2 bg-card" style={{ borderColor: paletteVar(categoryKey) }}>
                {v.photoThumbPath ? <Image src={`/api/images/${v.photoThumbPath}`} alt="" fill unoptimized className="object-contain" /> : null}
              </span>
              <span className="min-w-0 text-sm">
                <span className="block font-medium">{v.name}</span>
                {v.note ? <span className="block text-muted-foreground">{v.note}</span> : null}
                {v.detailsText || v.originText ? (
                  <span className="block">
                    {v.detailsText}
                    {v.originText ? <span className="text-muted-foreground">{v.detailsText ? ` · ${v.originText}` : v.originText}</span> : null}
                  </span>
                ) : null}
                <span className="block tabular-nums">
                  {v.proofText ? <span className={v.overrides.proof ? "text-foreground" : "text-muted-foreground"}>{v.proofText}</span> : null}
                  {v.proofText && v.msrp !== null ? <span className="text-muted-foreground"> · </span> : null}
                  {v.msrp !== null ? <span className={v.overrides.msrp ? "text-foreground" : "text-muted-foreground"}>{money(String(v.msrp))}</span> : null}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {data !== "loading" && data.more > 0 ? (
        <p className="mt-2 text-sm">
          {`${data.more} More ${data.more === 1 ? "Vintage" : "Vintages"} · `}
          <Link href={hrefFor(id)} className="underline underline-offset-2">
            Open the Label Page
          </Link>
        </p>
      ) : null}
    </div>
  );
}

const SORTS: Array<{ label: string; sort: ListSort; align?: "right" }> = [
  { label: "Label", sort: "brand" }, { label: "Category", sort: "category" }, { label: "Details", sort: "details" },
  { label: "Proof", sort: "proof", align: "right" }, { label: "MSRP", sort: "msrp", align: "right" }, { label: "Own", sort: "bottles", align: "right" },
];

function sortHref(state: LabelListState, sort: ListSort, active: boolean): Route {
  const query = serialiseListState({ ...state, sort, desc: active ? !state.desc : false, page: 1 });
  return (query === "" ? "/expressions" : `/expressions?${query}`) as Route;
}

function Th({ label, sort, align, state }: { label: string; sort: ListSort; align?: "right"; state: LabelListState }) {
  const active = sort === "brand" ? state.sort === "brand" || state.sort === "name" : state.sort === sort;
  // Outside Brand grouping the first column holds both, so Brand and Label are separate sorts (spec 5.2).
  const split = label === "Label" && state.group !== "brand";
  const link = (text: string, target: ListSort, on: boolean) => (
    <Link key={text} href={sortHref(state, target, on)} className={cn("-mx-1 inline-flex items-center gap-1 px-1 py-0.5 hover:text-foreground", on && "text-foreground")}>
      {text}
      {on ? state.desc ? <ArrowDown aria-hidden className="size-3" /> : <ArrowUp aria-hidden className="size-3" /> : <ChevronsUpDown aria-hidden className="size-3 opacity-40" />}
    </Link>
  );
  return (
    <th
      scope="col"
      aria-sort={active ? (state.desc ? "descending" : "ascending") : undefined}
      className={cn("h-9 whitespace-nowrap px-3 text-xs font-medium uppercase tracking-wide text-muted-foreground", align === "right" ? "text-right" : "text-left")}
    >
      {split ? (
        <span className="inline-flex items-center gap-2">
          {link("Brand", "brand", state.sort === "brand")}
          <span aria-hidden>·</span>
          {link("Label", "name", state.sort === "name")}
        </span>
      ) : (
        link(label, sort, active)
      )}
    </th>
  );
}

function Details({ row }: { row: LabelListRow }) {
  const text = row.details.facts.join(" · ");
  const full = [text, row.details.origin].filter(Boolean).join(" · ");
  return (
    <span className="block truncate" title={full || undefined}>
      {text}
      {row.details.origin ? <span className="text-muted-foreground">{text ? ` · ${row.details.origin}` : row.details.origin}</span> : null}
    </span>
  );
}

export function LabelListTable({ page, state }: { page: LabelListPage; state: LabelListState }) {
  const money = useMoney();
  const [folds, setFolds] = React.useState<FoldState>({});
  const [openVintages, setOpenVintages] = React.useState<Record<number, true>>({});
  const [openMissing, setOpenMissing] = React.useState<Record<number, true>>({});
  const [vintages, setVintages] = React.useState<Record<number, VintageData | "loading">>({});

  const [flash, setFlash] = React.useState<number | null>(null);

  // A rail jump: open the row's group, scroll to it, highlight it briefly. It arrives as an event (same page) or as a #label-ID hash (new page).
  const land = React.useCallback(
    (rowId: number) => {
      const target = page.rows.find((r) => r.id === rowId);
      if (!target) return;
      setFolds((s) => unfoldFor(s, target.groupKey));
      setFlash(rowId);
      requestAnimationFrame(() => document.getElementById(`label-${rowId}`)?.scrollIntoView({ block: "center" }));
      window.setTimeout(() => setFlash((f) => (f === rowId ? null : f)), 1600);
    },
    [page.rows],
  );
  React.useEffect(() => {
    const onJump = (e: Event) => land(Number((e as CustomEvent<number>).detail));
    window.addEventListener(JUMP_EVENT, onJump);
    return () => window.removeEventListener(JUMP_EVENT, onJump);
  }, [land]);
  React.useEffect(() => {
    const match = /^#label-(\d+)$/.exec(window.location.hash);
    if (!match) return;
    const timer = window.setTimeout(() => land(Number(match[1])), 0);
    return () => window.clearTimeout(timer);
  }, [land]);

  const groupKeys = page.groups.map((g) => g.key);
  const toggleLabel = foldToggleLabel(folds, groupKeys);
  const showCategory = state.group !== "category";
  const columns = showCategory ? 6 : 5;
  const groupOf = new Map(page.groups.map((g) => [g.key, g]));

  const toggleVintages = (id: number) => {
    setOpenVintages((o) => (o[id] ? Object.fromEntries(Object.entries(o).filter(([k]) => Number(k) !== id)) : { ...o, [id]: true }));
    if (vintages[id] === undefined) {
      setVintages((v) => ({ ...v, [id]: "loading" }));
      void loadVintagesAction(id).then((data) => setVintages((v) => ({ ...v, [id]: data })));
    }
  };
  const toggleMissing = (id: number) => setOpenMissing((o) => (o[id] ? Object.fromEntries(Object.entries(o).filter(([k]) => Number(k) !== id)) : { ...o, [id]: true }));

  let lastGroup: string | null | undefined;
  const body: React.ReactNode[] = [];
  for (const row of page.rows) {
    const group = row.groupKey !== null ? groupOf.get(row.groupKey) : undefined;
    if (row.groupKey !== lastGroup && group) {
      const folded = Boolean(folds[group.key]);
      body.push(
        <tr key={`g-${group.key}`} className="bg-muted/40">
          <th colSpan={columns} scope="colgroup" className="px-3 py-1.5 text-left font-normal">
            <button type="button" aria-expanded={!folded} onClick={() => setFolds((s) => toggleFold(s, group.key))} className="flex items-center gap-2 text-sm font-medium">
              {folded ? <ChevronRight aria-hidden className="size-4" /> : <ChevronDown aria-hidden className="size-4" />}
              {group.paletteKey ? <span aria-hidden className="size-2.5" style={{ background: paletteVar(group.paletteKey) }} /> : null}
              <span>{group.name}</span>
              <span className="text-xs font-normal tabular-nums text-muted-foreground">{`${group.total} ${group.total === 1 ? "label" : "labels"}`}</span>
              {group.continued ? <span className="text-xs font-normal text-muted-foreground">continued</span> : null}
            </button>
          </th>
        </tr>,
      );
    }
    lastGroup = row.groupKey;
    if (row.groupKey !== null && folds[row.groupKey]) continue;

    const incompleteOn = state.incomplete !== null && row.gaps.length > 0;
    body.push(
      <tr key={row.id} id={`label-${row.id}`} className={cn("border-b border-border transition-colors hover:bg-muted/50", flash === row.id && "label-flash")}>
        <td className="px-3 py-1.5 align-middle">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {state.group !== "brand" ? <span className="text-muted-foreground">{`${row.brand} ·`}</span> : null}
            <Link href={hrefFor(row.id)} className="min-w-0 truncate font-medium hover:underline" title={row.name}>
              {row.name}
            </Link>
            {row.vintageCount > 0 ? (
              <button type="button" aria-expanded={Boolean(openVintages[row.id])} onClick={() => toggleVintages(row.id)} className="rounded-full border border-border px-2 py-0.5 text-xs">
                {`${row.vintageCount} ${row.vintageCount === 1 ? "Vintage" : "Vintages"}`}
                <ChevronDown aria-hidden className="ml-0.5 inline size-3" />
              </button>
            ) : null}
            {incompleteOn ? (
              <button type="button" aria-expanded={Boolean(openMissing[row.id])} onClick={() => toggleMissing(row.id)} className="rounded-full border border-destructive/40 px-2 py-0.5 text-xs text-destructive">
                {`Missing ${row.gaps.length}`}
                <ChevronDown aria-hidden className="ml-0.5 inline size-3" />
              </button>
            ) : null}
          </div>
        </td>
        {showCategory ? (
          <td className="px-3 py-1.5 align-middle">
            <span className="flex items-center gap-2" title={row.category.name}>
              <span aria-hidden className="size-2.5 shrink-0" style={{ background: paletteVar(row.category.paletteKey) }} />
              <span className="truncate">{row.category.name}</span>
            </span>
          </td>
        ) : null}
        <td className="px-3 py-1.5 align-middle"><Details row={row} /></td>
        <td className="px-3 py-1.5 text-right align-middle tabular-nums">{row.proofText}</td>
        <td className="px-3 py-1.5 text-right align-middle tabular-nums">{formatMsrpRange(row.msrp, (n) => money(String(n)))}</td>
        <td className="px-3 py-1.5 text-right align-middle tabular-nums">{row.bottleCount > 0 ? `×${row.bottleCount}` : null}</td>
      </tr>,
    );
    if (incompleteOn && openMissing[row.id]) {
      body.push(
        <tr key={`m-${row.id}`}><td colSpan={columns} className="px-3 pb-2"><MissingLine id={row.id} gaps={row.gaps} /></td></tr>,
      );
    }
    if (row.vintageCount > 0 && openVintages[row.id]) {
      body.push(
        <tr key={`v-${row.id}`}>
          <td colSpan={columns} className="px-3 pb-3">
            <VintagePanel id={row.id} total={row.vintageCount} data={vintages[row.id] ?? "loading"} categoryKey={row.category.paletteKey} />
          </td>
        </tr>,
      );
    }
  }

  return (
    <div>
      {toggleLabel ? (
        <div className="mb-2 flex justify-end">
          <button type="button" onClick={() => setFolds((s) => foldAll(s, groupKeys))} className="text-sm underline underline-offset-2">
            {toggleLabel}
          </button>
        </div>
      ) : null}
      <div className="relative w-full overflow-x-auto">
        <table className="w-full min-w-[1000px] table-fixed caption-bottom text-sm">
          <colgroup>
            <col />
            {showCategory ? <col className="w-44" /> : null}
            <col className="w-80" />
            <col className="w-24" />
            <col className="w-24" />
            <col className="w-16" />
          </colgroup>
          <thead className="border-b border-border">
            <tr>
              {SORTS.filter((s) => showCategory || s.sort !== "category").map((s) => (
                <Th key={s.sort} {...s} state={state} />
              ))}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
    </div>
  );
}
