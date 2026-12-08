import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WHEELS } from "@/lib/tasting-wheels";
import { HUES, INK, RingIcon, WheelRing, slicePath } from "../wheel-ring";

const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };

describe("wheel ring colors", () => {
  it("prints the fixed ink on every slice label and outline, not a theme token", () => {
    const html = renderToStaticMarkup(<WheelRing wheel={WHEELS.bourbon} selected={3} onSelect={() => {}} />);
    expect(INK).toBe("#121D36");
    expect(html.match(new RegExp(`<g[^>]*fill="${INK}"`, "g"))).toHaveLength(16);
    expect(html).not.toContain("fill-foreground");
    expect(html).not.toContain("stroke-foreground");
    expect(renderToStaticMarkup(<RingIcon size={19} />)).not.toContain("stroke-foreground");
  });
  it.each(HUES.map((hue) => [hue]))("ink on %s has contrast >= 4.5", (hue) => {
    expect(contrast(INK, hue)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("wheel slices touch (owner, 2026-12-07)", () => {
  const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
  it("ends each slice on the edge where the next one starts, on both radii, all the way round", () => {
    for (const count of [5, 16, 17]) {
      for (let i = 0; i < count; i++) {
        const here = numbers(slicePath(i, count, 150, 63));
        const next = numbers(slicePath((i + 1) % count, count, 150, 63));
        // outer edge: this slice's outer arc ends where the next one starts; inner edge: its line ends where the next one's inner arc does
        expect(here[7]).toBeCloseTo(next[0]!, 6);
        expect(here[8]).toBeCloseTo(next[1]!, 6);
        expect(here[9]).toBeCloseTo(next[16]!, 6);
        expect(here[10]).toBeCloseTo(next[17]!, 6);
      }
    }
  });
  it("draws no slice scaled and only the chosen one heavy", () => {
    const html = renderToStaticMarkup(<WheelRing wheel={WHEELS.bourbon} selected={3} onSelect={() => {}} />);
    expect(html).not.toContain("scale(");
    expect(html.match(/stroke-width="3"/g)).toHaveLength(1);
    expect(html.match(/stroke-width="1"/g)).toHaveLength(15);
  });
});
