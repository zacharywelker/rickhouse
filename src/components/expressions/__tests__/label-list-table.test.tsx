import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIST_STATE, type LabelListPage, type LabelListRow, type LabelListState } from "@/lib/expressions/list-types";
import { listCategory } from "@/lib/expressions/list-category";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/expressions" }));
vi.mock("@/app/(app)/expressions/vintage-actions", () => ({ loadVintagesAction: async () => ({ rows: [], more: 0 }) }));

import { LabelListTable, MissingLine, VintagePanel } from "../label-list-table";

const bourbon = listCategory({ name: "Bourbon", slug: "bourbon", parentSlug: "american-whiskey", parentName: "American Whiskey" });
const row = (over: Partial<LabelListRow>): LabelListRow => ({
  id: 1, groupKey: "brand:1", brand: "Zq Alpha", brandId: 1, name: "Small Batch", category: bourbon,
  details: { facts: ["Cask Strength", "6 Yr"], origin: "Kentucky" }, proofText: "121.4–129.0", msrpText: "$49.99", bottleCount: 0, vintageCount: 0, gaps: [], ...over,
});
const make = (rows: LabelListRow[], groups: LabelListPage["groups"] = [{ key: "brand:1", name: "Zq Alpha", paletteKey: null, total: 12, continued: false }]): LabelListPage => ({
  rows, groups, total: rows.length, pageCount: 1, page: 1, rail: { caption: null, items: [] },
  gapCounts: { photo: 0, msrp: 0, proof: 0, age: 0, mashbill: 0, distillery: 0, fact: 0 }, gapAny: 0,
});
const render = (page: LabelListPage, over: Partial<LabelListState> = {}) => renderToStaticMarkup(<LabelListTable page={page} state={{ ...DEFAULT_LIST_STATE, ...over }} />);

describe("LabelListTable headers", () => {
  it("shows Label, Category, Details, Proof, MSRP, Own under Brand grouping", () => {
    const html = render(make([row({})]));
    for (const h of ["Label", "Category", "Details", "Proof", "MSRP", "Own"]) expect(html).toContain(`>${h}<`);
    expect(html).not.toContain("Brand · Label");
  });
  it("reads Brand · Label when not grouped by brand, and drops Category when grouped by it", () => {
    expect(render(make([row({ groupKey: null })], []), { group: "none" })).toContain("Brand · Label");
    expect(render(make([row({ groupKey: "category:bourbon" })]), { group: "category" })).not.toContain(">Category<");
  });
  it("marks the sorted header with aria-sort", () => {
    const html = render(make([row({})]), { group: "none", sort: "proof", desc: true });
    expect(html).toMatch(/aria-sort="descending"[^>]*>(?:(?!<th).)*Proof/);
    expect(html.match(/aria-sort="ascending"/g) ?? []).toHaveLength(0);
  });
});

describe("LabelListTable body", () => {
  it("renders group headings as buttons with the label count, and continued", () => {
    const html = render(make([row({})], [{ key: "brand:1", name: "Zq Alpha", paletteKey: null, total: 12, continued: true }]));
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*>(?:(?!<\/button>).)*Zq Alpha(?:(?!<\/button>).)*12/);
    expect(html).toContain("continued");
  });
  it("shows Collapse All only when grouped", () => {
    expect(render(make([row({})]))).toContain("Collapse All");
    expect(render(make([row({ groupKey: null })], []), { group: "none" })).not.toContain("Collapse All");
  });
  it("shows a vintages pill, Own as ×N or empty, and never a dash", () => {
    const html = render(make([row({ vintageCount: 9, bottleCount: 2 }), row({ id: 2, name: "Other", bottleCount: 0, proofText: null, msrpText: null, details: { facts: [], origin: null } })]));
    expect(html).toMatch(/aria-expanded="false"[^>]*>(?:(?!<\/button>).)*9 Vintages/);
    expect(html).toContain("×2");
    expect(html).not.toMatch(/—|&mdash;/);
  });
  it("prints Details with the origin dimmer", () => {
    const html = render(make([row({})]));
    expect(html).toContain("Cask Strength · 6 Yr");
    expect(html).toMatch(/<span[^>]*text-muted-foreground[^>]*>(?: · )?Kentucky<\/span>/);
  });
  it("links the label name to its page", () => {
    expect(render(make([row({ id: 7 })]))).toContain('href="/expressions/7"');
  });
});

describe("Missing pill", () => {
  const gappy = row({ gaps: ["photo", "msrp"] });
  it("is absent unless Incomplete is on", () => {
    expect(render(make([gappy]))).not.toContain("Missing");
  });
  it("reads Missing N, closed, when Incomplete is on", () => {
    expect(render(make([gappy]), { incomplete: "any" })).toMatch(/aria-expanded="false"[^>]*>(?:(?!<\/button>).)*Missing 2/);
  });
  it("opens to a line naming the gaps with a link to add them", () => {
    const html = renderToStaticMarkup(<MissingLine id={3} gaps={["photo", "msrp"]} />);
    expect(html).toContain("Missing: Photo, MSRP");
    expect(html).toContain("Add Them");
    expect(html).toContain('href="/expressions/3"');
  });
});

describe("VintagePanel", () => {
  const panel = renderToStaticMarkup(
    <VintagePanel id={4} total={6} data={{ more: 2, rows: [{ id: 1, name: "Batch 1", note: "First run", detailsText: "Cask Strength · 7 Yr", originText: null, proofText: "121.4", msrpText: "$89.99", hasPhoto: false, photoThumbPath: null, overrides: { proof: true, msrp: false } }] }} categoryKey="bourbon" />,
  );
  it("has a header, each vintage's Details line, and a footer for the rest", () => {
    expect(panel).toContain("Vintages · 6");
    expect(panel).toContain("Open Label Page");
    expect(panel).toContain("Cask Strength · 7 Yr");
    expect(panel).toContain("First run");
    expect(panel).toContain("2 More Vintages");
  });
  it("shows an overridden value in ink and an inherited one dimmer", () => {
    expect(panel).toMatch(/text-foreground[^>]*>121\.4</);
    expect(panel).toMatch(/text-muted-foreground[^>]*>\$89\.99</);
  });
});
