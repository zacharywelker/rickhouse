import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BottleSwitcher } from "../bottle-switcher";
import type { SwitcherItem } from "@/lib/field-guide/bottle-names";

const item = (id: number, main: string, count = 1): SwitcherItem => ({
  ids: Array.from({ length: count }, (_, i) => id + i),
  count,
  label: { id, base: main, main, status: "Sealed", groupKey: null },
});

describe("BottleSwitcher", () => {
  it("renders nothing for a single bottle", () => {
    expect(renderToStaticMarkup(<BottleSwitcher items={[item(1, "A")]} more={[]} selectedId={1} />)).toBe("");
  });

  it("renders a single collapsed group of identical sealed bottles", () => {
    const html = renderToStaticMarkup(<BottleSwitcher items={[item(5, "A", 3)]} more={[]} selectedId={6} />);
    expect(html).toContain("Sealed × 3");
    expect(html).toContain('href="/bottles/5"');
    expect(html).toContain('aria-current="page"');
  });

  it("renders two distinct bottles", () => {
    const html = renderToStaticMarkup(<BottleSwitcher items={[item(1, "A"), item(2, "B")]} more={[]} selectedId={1} />);
    expect(html).toContain('href="/bottles/2"');
  });

  it("links bottles, marks the selected one and shows +N and Sealed × n", () => {
    const html = renderToStaticMarkup(
      <BottleSwitcher items={[item(1, "A"), item(2, "B", 3)]} more={[item(9, "C"), item(10, "D")]} selectedId={1} />,
    );
    expect(html).toContain('href="/bottles/1"');
    expect(html).toContain('href="/bottles/2"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("Sealed × 3");
    expect(html).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*>\+2</);
  });
});
