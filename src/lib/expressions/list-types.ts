import { parseStyleTokens, type StyleToken } from "@/lib/mashbill-styles/filter";
import { PAGE_SIZES, first, idList } from "./filters";
import type { ListCategory, PaletteKey } from "./list-category";
import type { ListDetails } from "./list-details";

/** What can be missing from a label. Lives here (not in incomplete.ts, which is server-only) so the client can parse the URL. */
export type GapKind = "photo" | "msrp" | "proof" | "age" | "mashbill" | "distillery" | "fact";
export const GAP_KINDS: readonly GapKind[] = ["photo", "msrp", "proof", "age", "mashbill", "distillery", "fact"];

export type ListGroup = "brand" | "category" | "none";
export const LIST_GROUPS: readonly ListGroup[] = ["brand", "category", "none"];
export type ListSort = "brand" | "name" | "category" | "details" | "proof" | "msrp" | "bottles";
export const LIST_SORTS: readonly ListSort[] = ["brand", "name", "category", "details", "proof", "msrp", "bottles"];

export type LabelListState = {
  q: string | null; brandIds: number[]; categoryIds: number[]; styles: StyleToken[]; incomplete: "any" | GapKind[] | null;
  sort: ListSort; desc: boolean; page: number; pageSize: number; group: ListGroup;
};

export const DEFAULT_PAGE_SIZE = 50;
/** Brand grouping with sort "brand" orders labels by name inside each brand. */
export const DEFAULT_LIST_STATE: LabelListState = {
  q: null, brandIds: [], categoryIds: [], styles: [], incomplete: null, sort: "brand", desc: false, page: 1, pageSize: DEFAULT_PAGE_SIZE, group: "brand",
};

type Params = Record<string, string | string[] | undefined>;

function parseIncomplete(raw: string | null): LabelListState["incomplete"] {
  if (raw === null) return null;
  if (raw === "any") return "any";
  const kinds = raw.split(",").filter((k): k is GapKind => (GAP_KINDS as readonly string[]).includes(k));
  return kinds.length > 0 ? [...new Set(kinds)] : null;
}

export function parseListState(params: Params): LabelListState {
  const sortRaw = first(params, "sort");
  const sort: ListSort = sortRaw === "age" ? "details" : (LIST_SORTS as readonly string[]).includes(sortRaw ?? "") ? (sortRaw as ListSort) : DEFAULT_LIST_STATE.sort;
  const groupRaw = first(params, "group");
  const size = Number(first(params, "size"));
  const page = Number(first(params, "page"));
  return {
    q: first(params, "q"),
    brandIds: idList(params, "brand"),
    categoryIds: idList(params, "category"),
    styles: parseStyleTokens(first(params, "style")),
    incomplete: parseIncomplete(first(params, "inc")),
    sort,
    desc: first(params, "dir") === "desc",
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_PAGE_SIZE,
    group: (LIST_GROUPS as readonly string[]).includes(groupRaw ?? "") ? (groupRaw as ListGroup) : DEFAULT_LIST_STATE.group,
  };
}

/** Back to a query string, leaving out anything at its default so a plain view has a clean URL. */
export function serialiseListState(state: LabelListState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.brandIds.length > 0) params.set("brand", state.brandIds.join(","));
  if (state.categoryIds.length > 0) params.set("category", state.categoryIds.join(","));
  const styles = parseStyleTokens(state.styles.join(","));
  if (styles.length > 0) params.set("style", styles.join(","));
  if (state.incomplete !== null) params.set("inc", state.incomplete === "any" ? "any" : state.incomplete.join(","));
  if (state.group !== DEFAULT_LIST_STATE.group) params.set("group", state.group);
  if (state.sort !== DEFAULT_LIST_STATE.sort) params.set("sort", state.sort);
  if (state.desc) params.set("dir", "desc");
  if (state.page !== 1) params.set("page", String(state.page));
  if (state.pageSize !== DEFAULT_PAGE_SIZE) params.set("size", String(state.pageSize));
  return params.toString();
}

/** One place on the jump rail: a letter or a value tick, and the page and row it jumps to. */
export type RailItem = { label: string; page: number; rowId: number | null; groupKey: string | null };

export type LabelListRow = {
  id: number; groupKey: string | null; brand: string; brandId: number; name: string; category: ListCategory; details: ListDetails;
  proofText: string | null; msrp: { min: number | null; max: number | null }; bottleCount: number; vintageCount: number; gaps: GapKind[];
};
export type LabelListGroup = { key: string; name: string; paletteKey: PaletteKey | null; total: number; continued: boolean };
export type LabelListPage = {
  rows: LabelListRow[]; groups: LabelListGroup[]; total: number; pageCount: number; page: number;
  rail: { caption: string | null; items: RailItem[] }; gapCounts: Record<GapKind, number>;
  /** Labels with at least one gap (the "Any Missing Detail" count). */
  gapAny: number;
};
