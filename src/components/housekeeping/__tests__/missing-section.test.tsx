import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(app)/housekeeping/missing-actions", () => ({ fixMissingAction: vi.fn(), leaveBlankAction: vi.fn() }));
vi.mock("@/app/(app)/housekeeping/missing-link-actions", () => ({ acceptSuggestionAction: vi.fn(), labelPickerAction: vi.fn(), saveLinkChoiceAction: vi.fn() }));
vi.mock("@/components/expressions/label-link-pickers", () => ({ DistilleryPicker: () => null, MashbillPicker: () => null }));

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

  const fiveCounts = {
    ...counts,
    labels: 5,
    bottles: 4,
    "labels:msrp": 3,
    "labels:proof": 2,
    "labels:age": 4,
    "bottles:price": 2,
    "bottles:store": 2,
    "bottles:date": 3,
  };
  const stores = [
    { id: 3, name: "Binny's" },
    { id: 9, name: "Total Wine" },
  ];

  it("has five kinds of record in the tab nav, in order, each with its count", () => {
    const html = renderToStaticMarkup(<MissingSection state={state} counts={fiveCounts} rows={rows} window={window} total={2} />);
    const links = [...tabNav(html).matchAll(/<a [^>]*>([A-Za-z]+)<span[^>]*>(\d+)<\/span>/g)].map((m) => [m[1], m[2]]);
    expect(links).toEqual([
      ["Distilleries", "3"],
      ["Finishes", "2"],
      ["Stores", "1"],
      ["Labels", "5"],
      ["Bottles", "4"],
    ]);
  });

  it("shows the label pills with their counts, and Age current", () => {
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "labels", missingField: "age" }} counts={fiveCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />,
    );
    const nav = pillNav(html);
    expect(nav).toMatch(/MSRP<span[^>]*>3<\/span>/);
    expect(nav).toMatch(/Proof \/ ABV<span[^>]*>2<\/span>/);
    expect(nav).toMatch(/Age<span[^>]*>4<\/span>/);
    expect(nav).toMatch(/<a [^>]*aria-current="page"[^>]*>Age</);
  });

  it("shows the bottle pills with their counts, and Price paid current", () => {
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "bottles", missingField: "price" }} counts={fiveCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />,
    );
    const nav = pillNav(html);
    expect(nav).toMatch(/Price paid<span[^>]*>2<\/span>/);
    expect(nav).toMatch(/Store<span[^>]*>2<\/span>/);
    expect(nav).toMatch(/Date acquired<span[^>]*>3<\/span>/);
    expect(nav).toMatch(/<a [^>]*aria-current="page"[^>]*>Price paid</);
  });

  it("keeps the other sections' places on a label pill link, and carries the label tab and field", () => {
    const busy: PageState = { ...state, tab: "barrels", per: 12, offset: 5, dup: "stores", ttbOffset: 8, missingOffset: 16, missingTab: "labels", missingField: "msrp" };
    const html = renderToStaticMarkup(<MissingSection state={busy} counts={fiveCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />);
    const proof = hrefOf(html, "Proof / ABV");
    expect(proof).toContain("tab=barrels");
    expect(proof).toContain("per=12");
    expect(proof).toContain("dup=stores");
    expect(proof).toContain("to=8");
    expect(proof).toContain("mt=labels");
    expect(proof).toContain("mf=proof");
    expect(proof).not.toContain("mo=");
  });

  it("says so when a label age list is empty", () => {
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "labels", missingField: "age" }} counts={fiveCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />,
    );
    expect(html).toContain("Every label that takes an age has one, or is marked NAS, or you left it blank.");
    expect(html).not.toContain('role="group"');
  });

  it("says so when a bottle price list is empty", () => {
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "bottles", missingField: "price" }} counts={fiveCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />,
    );
    expect(html).toContain("Every bought bottle has a price, or you left it blank.");
    expect(html).not.toContain('role="group"');
  });

  it("passes the stores to the bottle store rows", () => {
    const bottles: MissingRow[] = [{ id: 7, name: "Eagle Rare 10", meta: "Bourbon · 1 bottle", country: null }];
    const html = renderToStaticMarkup(
      <MissingSection state={{ ...state, missingTab: "bottles", missingField: "store" }} counts={fiveCounts} rows={bottles} window={pageWindow(1, 8, 0)} total={1} stores={stores} />,
    );
    expect(html).toContain('aria-label="Store for Eagle Rare 10"');
    expect(html).toContain("Binny&#x27;s");
    expect(html).toContain("Total Wine");
    expect(html).toContain('value="9"');
  });
});

describe("MissingSection, label mashbill and distillery pills", () => {
  const labelCounts = { ...counts, "labels:msrp": 3, "labels:proof": 2, "labels:age": 4, "labels:mashbill": 4, "labels:distillery": 6 };
  const labelState: PageState = { ...state, tab: "labels", missingTab: "labels", missingField: "distillery" };
  const busyLabels: PageState = { ...state, tab: "barrels", per: 12, offset: 5, dup: "stores", ttbOffset: 8, missingOffset: 16, missingTab: "labels", missingField: "mashbill" };

  it("lists the label pills in order, with their counts, and marks Distillery current", () => {
    const html = renderToStaticMarkup(<MissingSection state={labelState} counts={labelCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />);
    const links = [...pillNav(html).matchAll(/<a [^>]*>([^<]+)<span[^>]*>(\d+)<\/span>/g)].map((m) => [m[1], m[2]]);
    expect(links).toEqual([
      ["MSRP", "3"],
      ["Proof / ABV", "2"],
      ["Age", "4"],
      ["Mashbill", "4"],
      ["Distillery", "6"],
    ]);
    expect(pillNav(html)).toMatch(/<a [^>]*aria-current="page"[^>]*>Distillery</);
    expect(pillNav(html)).not.toMatch(/aria-current="page"[^>]*>Mashbill</);
  });

  it("links the Mashbill pill with its field and keeps the other sections' places", () => {
    const html = renderToStaticMarkup(<MissingSection state={busyLabels} counts={labelCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />);
    const mashbill = hrefOf(html, "Mashbill");
    expect(mashbill).toContain("mt=labels");
    expect(mashbill).toContain("mf=mashbill");
    expect(mashbill).toContain("tab=barrels");
    expect(mashbill).toContain("per=12");
    expect(mashbill).toContain("dup=stores");
    expect(mashbill).toContain("to=8");
    expect(mashbill).not.toContain("mo=");
  });

  it("renders mashbill rows as link rows, not plain rows", () => {
    const html = renderToStaticMarkup(<MissingSection state={{ ...labelState, missingField: "mashbill" }} counts={labelCounts} rows={rows} window={window} total={2} />);
    expect(html).toContain('aria-label="Four Roses Distillery: no mashbill"');
    expect(html).toContain('aria-label="Hibiki Distillery: no mashbill"');
    expect(html.match(/>Choose another<\/button>/g)).toHaveLength(2);
    expect(html).not.toContain(">Save</button>");
  });

  it("renders distillery rows as link rows, not plain rows", () => {
    const html = renderToStaticMarkup(<MissingSection state={labelState} counts={labelCounts} rows={rows} window={window} total={2} />);
    expect(html).toContain('aria-label="Four Roses Distillery: no distillery"');
    expect(html).toContain('aria-label="Hibiki Distillery: no distillery"');
    expect(html.match(/>Choose another<\/button>/g)).toHaveLength(2);
    expect(html).not.toContain(">Save</button>");
  });

  it("keeps the plain rows with their MSRP input for the MSRP pill", () => {
    const html = renderToStaticMarkup(<MissingSection state={{ ...labelState, missingField: "msrp" }} counts={labelCounts} rows={rows} window={window} total={2} />);
    expect(html).toContain('aria-label="Four Roses Distillery: no MSRP"');
    expect(html.match(/name="msrp"/g)).toHaveLength(2);
    expect(html).toContain(">Save</button>");
    expect(html).not.toContain(">Choose another</button>");
  });

  it("says so when a label mashbill list is empty", () => {
    const html = renderToStaticMarkup(<MissingSection state={{ ...labelState, missingField: "mashbill" }} counts={labelCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />);
    expect(html).toContain("Every label that takes a mashbill has one, or its distillery is undisclosed, or you left it blank.");
    expect(html).not.toContain('role="group"');
  });

  it("says so when a label distillery list is empty", () => {
    const html = renderToStaticMarkup(<MissingSection state={labelState} counts={labelCounts} rows={[]} window={pageWindow(0, 8, 0)} total={0} />);
    expect(html).toContain("Every label has a distillery, or its brand is a non-distiller producer, or you left it blank.");
    expect(html).not.toContain('role="group"');
  });
});
