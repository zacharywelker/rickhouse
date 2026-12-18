import type { TastingSort } from "@/lib/tastings";

export type JournalUrl = {
  page: number;
  size: 10 | 30 | 50;
  q: string;
  sort: TastingSort;
  category: string;
  minRating: number;
  flavor: string;
  sel: number | null;
  /** `pour={bottleId}`: open the writing area with this bottle chosen (the bottle page's Log a tasting). */
  pour: number | null;
  cmp: number[];
  /** The compare view is open (`compare=1`); it only shows while at least two chosen pours still exist. */
  cv: boolean;
};

function positiveInteger(value: string | null): number | null {
  const number = Number(value);
  // At most the largest 32-bit integer: bigger values are never ids or pages here, and the database would refuse them.
  return Number.isInteger(number) && number > 0 && number <= 2_147_483_647 ? number : null;
}

/** Next hands page.tsx a record whose values may be arrays (`?q=a&q=b`): keep the first value of each key. */
export function paramsFromRecord(record: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  return params;
}

export function parseJournalUrl(params: URLSearchParams): JournalUrl {
  const size = Number(params.get("size"));
  const sort = params.get("sort");
  const minRating = Number(params.get("minRating"));
  const cmp: number[] = [];

  for (const value of (params.get("cmp") ?? "").split(",")) {
    const id = positiveInteger(value);
    if (id !== null && !cmp.includes(id)) cmp.push(id);
    if (cmp.length === 4) break;
  }

  return {
    page: positiveInteger(params.get("page")) ?? 1,
    size: size === 10 || size === 30 || size === 50 ? size : 30,
    q: (params.get("q") ?? "").trim().slice(0, 100),
    sort: sort === "high" || sort === "low" ? sort : "new",
    category: (params.get("category") ?? "").trim(),
    minRating: minRating === 7 || minRating === 8 || minRating === 9 ? minRating : 0,
    flavor: (params.get("flavor") ?? "").trim(),
    sel: positiveInteger(params.get("sel")),
    pour: positiveInteger(params.get("pour")),
    cmp,
    cv: params.get("compare") === "1",
  };
}

/** Builds a Journal link; callers reset page when changing filters. */
export function journalHref(url: Partial<JournalUrl>): string {
  const params = new URLSearchParams();
  const q = (url.q ?? "").trim().slice(0, 100);
  const category = (url.category ?? "").trim();
  const flavor = (url.flavor ?? "").trim();

  if (url.page !== undefined && url.page !== 1) params.set("page", String(url.page));
  if (url.size !== undefined && url.size !== 30) params.set("size", String(url.size));
  if (q) params.set("q", q);
  if (url.sort !== undefined && url.sort !== "new") params.set("sort", url.sort);
  if (category) params.set("category", category);
  if (url.minRating !== undefined && url.minRating !== 0) params.set("minRating", String(url.minRating));
  if (flavor) params.set("flavor", flavor);
  if (url.sel !== undefined && url.sel !== null) params.set("sel", String(url.sel));
  if (url.pour !== undefined && url.pour !== null) params.set("pour", String(url.pour));
  if (url.cmp?.length) params.set("cmp", url.cmp.join(","));
  if (url.cv) params.set("compare", "1");

  const query = params.toString();
  return query ? `/journal?${query}` : "/journal";
}
