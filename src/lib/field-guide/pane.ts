import type { SelectionKind } from "./selection";

export type PaneTasting = {
  id: number;
  bottleId: number | null;
  tastedOn: string;
  rating: number | null;
  nose: string | null;
  palate: string | null;
  finish: string | null;
  overall: string | null;
  tags: string[];
};
export type PaneScope = "bottle" | "label";

export const TREND_LIMIT = 15;
export const LIST_LIMIT = 3;

export function defaultPaneScope(selection: SelectionKind | null): PaneScope {
  return selection ? "bottle" : "label";
}

export function paneModel(all: PaneTasting[], bottleId: number, scope: PaneScope) {
  const list = all
    .filter((x) => scope === "label" || x.bottleId === bottleId)
    .sort((a, b) => (a.tastedOn === b.tastedOn ? b.id - a.id : a.tastedOn < b.tastedOn ? 1 : -1));
  const ratings = list.flatMap((x) => (x.rating == null ? [] : [x.rating]));
  const trend = list.filter((x) => x.rating != null).slice(0, TREND_LIMIT).reverse();

  const seen = new Map<string, { name: string; n: number }>();
  for (const x of list)
    for (const raw of x.tags) {
      const name = raw.trim();
      if (!name) continue;
      const e = seen.get(name.toLowerCase());
      if (e) e.n++;
      else seen.set(name.toLowerCase(), { name, n: 1 });
    }
  const flavors = [...seen.values()]
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((e) => e.name);

  return {
    list,
    latestThree: list.slice(0, LIST_LIMIT),
    trend,
    average: ratings.length ? Math.round((ratings.reduce((s, r) => s + r, 0) / ratings.length) * 10) / 10 : null,
    best: ratings.length ? Math.max(...ratings) : null,
    flavors,
  };
}
