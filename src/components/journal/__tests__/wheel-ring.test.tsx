import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WHEELS } from "@/lib/tasting-wheels";
import { HUES, INK, RingIcon, WheelRing } from "../wheel-ring";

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
