import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(app)/housekeeping/missing-actions", () => ({ fixMissingAction: vi.fn(), leaveBlankAction: vi.fn() }));

import { MissingSection } from "../missing-section";
import { pageWindow } from "@/lib/housekeeping/photo-params";
import type { PageState } from "@/lib/housekeeping/page-state";
import type { MissingRow } from "@/lib/housekeeping/missing-queries";

const state: PageState = {
  tab: "labels",
  per: 8,
  offset: 0,
  dup: null,
  ttbOffset: 0,
  ttbPer: 8,
  missingTab: "distilleries",
  missingField: "location",
  missingOffset: 0,
  missingPer: 8,
};
const counts = { distilleries: 3, finishes: 2, stores: 1, "distilleries:location": 2, "distilleries:registry": 2, "finishes:type": 2, "stores:location": 1 };
const rows: MissingRow[] = [
  { id: 1, name: "Four Roses Distillery", meta: "Bourbon · 1 bottle", country: "USA" },
  { id: 2, name: "Hibiki Distillery", meta: "Japanese whiskey · 2 bottles", country: "Japan" },
];
const window = pageWindow(2, 8, 0);

const tabNav = (html: string) => html.match(/<nav aria-label="Kinds of record with missing details"[\s\S]*?<\/nav>/)?.[0] ?? "";
const pillNav = (html: string) => html.match(/<nav aria-label="What is missing"[\s\S]*?<\/nav>/)?.[0] ?? "";
const hrefOf = (html: string, text: string) => html.match(new RegExp(`<a [^>]*href="([^"]*)"[^>]*>${text}<`))?.[1] ?? "";

describe("MissingSection", () => {
  it("is a named section under the heading Missing details", () => {
    const html = renderToStaticMarkup(<MissingSection state={state} counts={counts} rows={rows} window={window} total={2} />);
    expect(html).toContain('aria-labelledby="missing-heading"');
    expect(html).toMatch(/<h2[^>]*>Missing details<\/h2>/);
  });

  it("has a tab for each kind of record, with its count, and marks the current tab", () => {
    const html = renderToStaticMarkup(<MissingSection state={state} counts={counts} rows={rows} window={window} total={2} />);
    const nav = tabNav(html);
    expect(nav).toMatch(/Distilleries<span[^>]*>3<\/span>/);
    expect(nav).toMatch(/Finishes<span[^>]*>2<\/span>/);
    expect(nav).toMatch(/Stores<span[^>]*>1<\/span>/);
    expect(nav).toMatch(/<a [^>]*aria-current="page"[^>]*>Distilleries</);
    expect(nav).not.toMatch(/aria-current="page"[^>]*>Finishes</);
  });

  it("shows the pills for distilleries with their counts and the current one marked", () => {
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingField: "registry" }} counts={counts} rows={rows} window={window} total={2} />,
    );
    const nav = pillNav(html);
    expect(nav).toMatch(/Location<span[^>]*>2<\/span>/);
    expect(nav).toMatch(/DSP \/ NOM<span[^>]*>2<\/span>/);
    expect(nav).toMatch(/<a [^>]*aria-current="page"[^>]*>DSP \/ NOM</);
    expect(nav).not.toMatch(/aria-current="page"[^>]*>Location</);
  });

  it("shows no pills for finishes or stores", () => {
    const finishes = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "finishes", missingField: "type" }} counts={counts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />,
    );
    const stores = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "stores", missingField: "location" }} counts={counts} rows={rows} window={window} total={2} />,
    );
    expect(finishes).not.toContain('aria-label="What is missing"');
    expect(stores).not.toContain('aria-label="What is missing"');
  });

  it("keeps the other sections' places in a tab link and resets this section's offset", () => {
    const busy: PageState = { ...state, tab: "barrels", per: 12, offset: 5, dup: "stores", ttbOffset: 8, missingOffset: 16 };
    const html = renderToStaticMarkup(<MissingSection state={busy} counts={counts} rows={rows} window={window} total={2} />);
    const finishes = hrefOf(html, "Finishes");
    expect(finishes).toContain("tab=barrels");
    expect(finishes).toContain("per=12");
    expect(finishes).toContain("offset=5");
    expect(finishes).toContain("dup=stores");
    expect(finishes).toContain("to=8");
    expect(finishes).toContain("mt=finishes");
    expect(finishes).not.toContain("mo=");
  });

  it("keeps the places when a pill is chosen, and resets the offset", () => {
    const busy: PageState = { ...state, tab: "barrels", per: 12, offset: 5, dup: "stores", ttbOffset: 8, missingOffset: 16 };
    const html = renderToStaticMarkup(<MissingSection state={busy} counts={counts} rows={rows} window={window} total={2} />);
    const dsp = hrefOf(html, "DSP / NOM");
    expect(dsp).toContain("mf=registry");
    expect(dsp).not.toContain("mo=");
  });

  it("lists one group per row", () => {
    const html = renderToStaticMarkup(<MissingSection state={state} counts={counts} rows={rows} window={window} total={2} />);
    expect(html.match(/role="group"/g)).toHaveLength(2);
    expect(html).toContain("Four Roses Distillery");
    expect(html).toContain("Hibiki Distillery");
  });

  it("says so when a distillery location list is empty", () => {
    const html = renderToStaticMarkup(<MissingSection state={state} counts={counts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />);
    expect(html).toContain("Every distillery has a place, or you left it blank.");
    expect(html).not.toContain('role="group"');
  });

  it("says so when a finish list is empty", () => {
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "finishes", missingField: "type" }} counts={counts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />,
    );
    expect(html).toContain("Every finish has a type, or you left it as Other.");
    expect(html).not.toContain('role="group"');
  });

  it("has a per-page select and a range with a Next link to the next window", () => {
    const html = renderToStaticMarkup(<MissingSection state={state} counts={counts} rows={rows} window={pageWindow(20, 8, 0)} total={20} />);
    expect(html).toContain('aria-label="Missing details per page"');
    expect(html).toContain("1–8 of 20");
    expect(hrefOf(html, "Next")).toContain("mo=8");
  });
});
