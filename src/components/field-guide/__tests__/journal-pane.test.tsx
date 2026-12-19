import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JournalPane } from "../journal-pane";
import type { PaneTasting } from "@/lib/field-guide/pane";

const t = (id: number, over: Partial<PaneTasting> = {}): PaneTasting => ({
  id, bottleId: 1, tastedOn: `2026-12-0${id}`, rating: 8.7, nose: null, palate: null, finish: null, overall: null, tags: [], ...over,
});
const render = (tastings: PaneTasting[], selection: "Private Selection" | null = null, logHref: string | null = "/journal?pour=1") =>
  renderToStaticMarkup(<JournalPane bottleId={1} label="Brand Label" selection={selection} tastings={tastings} logHref={logHref} />);

describe("JournalPane", () => {
  it("reads 8.7/10, with round flavor pills and the four notes", () => {
    const html = render([t(1, { nose: "n", palate: "p", finish: "f", overall: "o", tags: ["fruit/cherry"] })]);
    expect(html).toContain("8.7/10");
    expect(html).toContain("rounded-full");
    for (const name of ["Nose", "Palate", "Finish", "Overall"]) expect(html).toContain(name);
    expect(html).toContain('href="/journal?pour=1"');
  });
  it("writes a whole rating without a decimal", () => {
    expect(render([t(1, { rating: 8 })])).toContain("8/10");
  });
  it("lists at most 3 and offers See all only past 3", () => {
    const four = [1, 2, 3, 4].map((i) => t(i));
    const html = render(four);
    expect(html.match(/data-testid="journal-tasting"/g)).toHaveLength(3);
    expect(html).toContain("See all 4 tastings in the Journal");
    expect(render(four.slice(0, 3))).not.toContain("See all");
  });
  it("shows the scope switch only with a selection, defaulting to this bottle", () => {
    expect(render([t(1)])).not.toContain("aria-pressed");
    const html = render([t(1)], "Private Selection");
    expect(html).toContain("Label");
    expect(html).toContain("Private Selection");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Private Selection/);
  });
  it("omits Log a tasting without a link, keeping the rest of the pane", () => {
    const html = render([t(1)], null, null);
    expect(html).not.toContain("Log a tasting");
    expect(html).toContain("8.7/10");
  });
  it("shows a selected trend tasting beyond the latest three, with a link to open it", () => {
    // The three newest are unrated, so the trend's selected (newest rated) tasting is the fourth.
    const html = render([t(1, { rating: 6, overall: "Old but good" }), t(2, { rating: null }), t(3, { rating: null }), t(4, { rating: null })]);
    expect(html).toContain('data-testid="journal-picked"');
    expect(html).toContain("Old but good");
    expect(html).toContain('href="/journal?sel=1"');
  });
  it("links See all to the newest tasting so the Journal opens on this label", () => {
    expect(render([1, 2, 3, 4].map((i) => t(i)))).toContain('href="/journal?sel=4"');
  });
});
