import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIST_STATE } from "@/lib/expressions/list-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/expressions" }));

import { LabelListPager, pageWindow } from "../label-list-pager";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("pageWindow", () => {
  it("shows first, last and the current page with one either side", () => {
    expect(pageWindow(1, 7)).toEqual([1, 2, "…", 7]);
    expect(pageWindow(4, 7)).toEqual([1, "…", 3, 4, 5, "…", 7]);
    expect(pageWindow(7, 7)).toEqual([1, "…", 6, 7]);
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, "…", 5]);
    expect(pageWindow(1, 1)).toEqual([1]);
  });
});

describe("LabelListPager", () => {
  const render = (page: number, pageCount = 7) =>
    renderToStaticMarkup(<LabelListPager state={{ ...DEFAULT_LIST_STATE, page }} page={page} pageCount={pageCount} total={347} />);

  it("reads Showing 1–50 of 347 labels, with Previous disabled on page one", () => {
    const html = render(1);
    expect(text(html)).toContain("Showing 1–50 of 347 labels");
    expect(html).toMatch(/aria-disabled="true"[^>]*>(?:(?!<\/).)*Previous/);
    expect(text(html)).toContain("1 2 … 7");
  });

  it("marks the current page and links the others to their page number", () => {
    const html = render(4);
    expect(text(html)).toContain("1 … 3 4 5 … 7");
    expect(html).toMatch(/aria-current="page"[^>]*>4</);
    expect(html).toContain("page=3");
    expect(html).not.toMatch(/aria-disabled="true"[^>]*>(?:(?!<\/).)*Next/);
  });

  it("clips the last page's range to the total, and offers 25, 50, 100, 250 per page", () => {
    const html = render(7);
    expect(text(html)).toContain("Showing 301–347 of 347 labels");
    for (const n of [25, 50, 100, 250]) expect(html).toContain(`value="${n}"`);
  });
});
