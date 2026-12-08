import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIST_STATE } from "@/lib/expressions/list-types";
import { listCategory } from "@/lib/expressions/list-category";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/expressions" }));

import { BrandChecklist, CategoryChecklist, IncompleteChecklist, LabelListFilters } from "../label-list-filters";

const scotch = { id: 1, category: listCategory({ name: "Scotch", slug: "scotch", parentSlug: null, parentName: null }), count: 12 };
const bourbon = { id: 2, category: listCategory({ name: "Bourbon", slug: "bourbon", parentSlug: "american-whiskey", parentName: "American Whiskey" }), count: 30 };
const rum = { id: 3, category: listCategory({ name: "Rum", slug: "rum", parentSlug: null, parentName: null }), count: 5 };
const gapCounts = { photo: 4, msrp: 3, proof: 2, age: 1, mashbill: 6, distillery: 7, fact: 8 };
const render = (over = {}) =>
  renderToStaticMarkup(<LabelListFilters state={{ ...DEFAULT_LIST_STATE, ...over }} categories={[scotch, bourbon, rum]} brands={[{ id: 9, name: "Zq", count: 3 }]} gapCounts={gapCounts} gapAny={20} total={47} />);

describe("LabelListFilters", () => {
  it("has exactly three filter chips and no Owned control", () => {
    const html = render();
    expect(html.match(/aria-label="Filter by (category|brand|incomplete)"/g)).toHaveLength(3);
    expect(html).not.toMatch(/owned/i);
  });

  it("names a one-category selection on its chip", () => {
    expect(render({ categoryIds: [1] })).toContain("Category");
    expect(render({ categoryIds: [1] })).toMatch(/Category[^<]*<span[^>]*> · Scotch<\/span>/);
    expect(render({ categoryIds: [1, 2] })).toMatch(/ · 2</);
  });

  it("offers Group as Brand, Category, None, with the current one pressed, and no Collapse All", () => {
    const html = render({ group: "brand" });
    expect(html).toMatch(/aria-pressed="true"[^>]*>Brand</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Category</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>None</);
    expect(html).not.toMatch(/Collapse All/);
  });

  it("shows the label total", () => {
    expect(render()).toContain("47 labels");
  });
});

describe("Incomplete list", () => {
  const html = renderToStaticMarkup(<IncompleteChecklist value={["photo"]} gapCounts={gapCounts} gapAny={20} onChange={() => {}} />);
  it("is Title Case with a count per kind, and the explanation in a sentence", () => {
    for (const text of ["Any Missing Detail", "Photo", "MSRP", "Proof", "Age", "Mashbill", "Distillery", "Key Fact"]) expect(html).toContain(text);
    expect(html).toMatch(/Any Missing Detail<\/span><span[^>]*>20</);
    expect(html).toMatch(/Key Fact<\/span><span[^>]*>8</);
    expect(html).toMatch(/aria-checked="true"[^>]*>(?:(?!<button).)*Photo/);
    expect(html).toContain("A label is incomplete when");
  });
});

describe("Category and Brand lists", () => {
  it("groups categories by family in family order and shows counts", () => {
    const html = renderToStaticMarkup(<CategoryChecklist categories={[rum, scotch, bourbon]} selected={[2]} onToggle={() => {}} />);
    expect(html.indexOf("Whiskey")).toBeLessThan(html.indexOf("Rum"));
    expect(html).toMatch(/Bourbon<\/span><span[^>]*>30</);
  });
  it("puts selected brands first", () => {
    const html = renderToStaticMarkup(<BrandChecklist brands={[{ id: 1, name: "Alpha", count: 1 }, { id: 2, name: "Beta", count: 2 }]} selected={[2]} onToggle={() => {}} />);
    expect(html.indexOf("Beta")).toBeLessThan(html.indexOf("Alpha"));
  });
});
