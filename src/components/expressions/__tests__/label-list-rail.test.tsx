import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIST_STATE } from "@/lib/expressions/list-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/expressions" }));

import { LabelListRail } from "../label-list-rail";

const items = [
  { label: "A", page: 1, rowId: 10, groupKey: "brand:1" },
  { label: "C", page: 2, rowId: 20, groupKey: "brand:3" },
];

describe("LabelListRail", () => {
  it("renders nothing when there is no caption", () => {
    expect(renderToStaticMarkup(<LabelListRail rail={{ caption: null, items: [] }} page={1} state={DEFAULT_LIST_STATE} />)).toBe("");
  });

  it("shows the caption and every letter, linking only the ones that have a row", () => {
    const html = renderToStaticMarkup(<LabelListRail rail={{ caption: "Brand", items }} page={1} state={DEFAULT_LIST_STATE} />);
    expect(html).toContain("Brand");
    expect(html).toContain('aria-label="Jump by Brand"');
    expect(html.match(/<a /g) ?? []).toHaveLength(2);
    expect(html).toMatch(/>B<\/span>/);
    expect(html).toContain('href="/expressions?page=2#label-20"');
  });

  it("lists value ticks as they come, with no dim placeholders", () => {
    const ticks = [{ label: "90", page: 1, rowId: 1, groupKey: null }, { label: "100", page: 1, rowId: 2, groupKey: null }];
    const html = renderToStaticMarkup(<LabelListRail rail={{ caption: "Proof", items: ticks }} page={1} state={{ ...DEFAULT_LIST_STATE, group: "none", sort: "proof" }} />);
    expect(html.match(/<a /g) ?? []).toHaveLength(2);
    expect(html).not.toMatch(/>B<\/span>/);
  });
});
