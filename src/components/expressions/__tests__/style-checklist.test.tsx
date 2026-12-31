import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { StyleChecklist } from "../style-checklist";

const facets = [
  { token: "rye-whiskey", count: 12 },
  { token: "rye-whiskey/barely-legal-rye", count: 5 },
  { token: "rye-whiskey/high-rye-whiskey", count: 7 },
  { token: "wheated-bourbon", count: 14 },
  { token: "wheated-bourbon/traditional-wheat", count: 6 },
  { token: "wheated-bourbon/medium-wheat", count: 7 },
  { token: "wheated-bourbon/none", count: 1 },
  { token: "rye-recipe-bourbon", count: 88 },
  { token: "unknown", count: 9 },
];

type Props = React.ComponentProps<typeof StyleChecklist>;
const props = (over: Partial<Props> = {}): Props => ({ facets, selected: [], onChange: () => {}, showCounts: true, ...over });

/** The checkbox rows as a reader sees them: accessible name (or visible text), state, indent and visible text. */
function rows(p: Props) {
  const html = renderToStaticMarkup(<StyleChecklist {...p} />);
  return [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs, inner]) => {
    const text = inner!.replace(/<[^>]*>/g, "");
    return {
      role: /role="checkbox"/.exec(attrs!) ? "checkbox" : null,
      checked: /aria-checked="([^"]*)"/.exec(attrs!)?.[1],
      name: /aria-label="([^"]*)"/.exec(attrs!)?.[1] ?? text,
      text,
      indented: /\bpl-8\b/.test(attrs!),
    };
  });
}
const byName = (p: Props, name: string) => rows(p).find((r) => r.name === name)!;

describe("StyleChecklist", () => {
  it("lists families in catalog order with their styles under them, every row a checkbox", () => {
    const list = rows(props());
    expect(list.map((r) => r.name)).toEqual([
      "Rye Whiskey", "Rye Whiskey · Barely legal rye", "Rye Whiskey · High-rye",
      "Wheated Bourbon", "Wheated Bourbon · Traditional wheat", "Wheated Bourbon · Medium wheat", "Wheated Bourbon · No style",
      "Rye-recipe Bourbon", "Unknown",
    ]);
    expect(list.every((r) => r.role === "checkbox")).toBe(true);
    expect(list.map((r) => r.indented)).toEqual([false, true, true, false, true, true, true, false, false]);
  });

  it("shows only the style name on a style row, and the count on every row", () => {
    const list = rows(props());
    expect(list[2]!.text).toBe("High-rye7");
    expect(list[0]!.text).toBe("Rye Whiskey12");
    expect(list[6]!.text).toBe("No style1");
  });

  it("shows no counts when asked not to", () => {
    expect(rows(props({ showCounts: false })).map((r) => r.text)).toContain("High-rye");
    expect(rows(props({ showCounts: false })).map((r) => r.text)).toContain("Unknown");
  });

  it("ticks a family's styles when the family is ticked, and nothing else", () => {
    const p = props({ selected: ["wheated-bourbon"] });
    expect(["Wheated Bourbon", "Wheated Bourbon · Traditional wheat", "Wheated Bourbon · Medium wheat", "Wheated Bourbon · No style"].map((n) => byName(p, n).checked)).toEqual(["true", "true", "true", "true"]);
    expect(byName(p, "Rye Whiskey").checked).toBe("false");
    expect(byName(p, "Rye Whiskey · High-rye").checked).toBe("false");
  });

  it("marks a family with only some styles ticked as mixed, not ticked", () => {
    const p = props({ selected: ["wheated-bourbon/traditional-wheat", "wheated-bourbon/none"] });
    expect(byName(p, "Wheated Bourbon").checked).toBe("mixed");
    expect(byName(p, "Wheated Bourbon · Traditional wheat").checked).toBe("true");
    expect(byName(p, "Wheated Bourbon · Medium wheat").checked).toBe("false");
    expect(byName(p, "Rye Whiskey").checked).toBe("false");
  });

  it("keeps a picked token that has no facet, ticked, with a count of 0", () => {
    const p = props({ selected: ["wheated-bourbon/high-wheat", "malt-100"] });
    const high = byName(p, "Wheated Bourbon · High wheat");
    expect(high.checked).toBe("true");
    expect(high.text).toBe("High wheat0");
    expect(byName(p, "100% Malt").checked).toBe("true");
    // In catalog order, and a family row exists above its lone style.
    const names = rows(p).map((r) => r.name);
    expect(names.indexOf("100% Malt")).toBeLessThan(names.indexOf("Rye Whiskey"));
    expect(names.indexOf("Wheated Bourbon · Medium wheat")).toBeLessThan(names.indexOf("Wheated Bourbon · High wheat"));
  });

  it("says so when there is nothing to list", () => {
    const html = renderToStaticMarkup(<StyleChecklist {...props({ facets: [] })} />);
    expect(html).toContain("No mashbills on your labels yet.");
    expect(html).not.toContain("<button");
  });
});

/** Calls the component (it has no hooks) and returns the toggle handler of each row, by token. */
function handlers(p: Props) {
  const found = new Map<string, () => void>();
  const walk = (node: React.ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement(child)) return;
      const el = child as React.ReactElement<{ onToggle?: () => void; children?: React.ReactNode }>;
      if (typeof el.props.onToggle === "function" && el.key !== null) found.set(String(el.key), el.props.onToggle);
      walk(el.props.children);
    });
  };
  walk(StyleChecklist(p));
  return found;
}
const click = (p: Props, token: string) => handlers(p).get(token)!();

describe("StyleChecklist clicks", () => {
  it("hands over picks in catalog order, not click order", () => {
    const onChange = vi.fn();
    click(props({ selected: ["wheated-bourbon"], onChange }), "rye-whiskey");
    expect(onChange).toHaveBeenCalledWith(["rye-whiskey", "wheated-bourbon"]);
  });

  it("unticking one style under a ticked family keeps its siblings, including No style", () => {
    const onChange = vi.fn();
    click(props({ selected: ["wheated-bourbon"], onChange }), "wheated-bourbon/medium-wheat");
    expect(onChange).toHaveBeenCalledWith(["wheated-bourbon/traditional-wheat", "wheated-bourbon/none"]);
  });

  it("keeps a picked token that has no facet when a sibling is unticked", () => {
    const onChange = vi.fn();
    click(props({ selected: ["wheated-bourbon"], facets: facets.filter((f) => f.token !== "wheated-bourbon/medium-wheat"), onChange }), "wheated-bourbon/traditional-wheat");
    expect(onChange).toHaveBeenCalledWith(["wheated-bourbon/none"]);
  });

  it("keeps a picked token with no facet alongside a style that is ticked next", () => {
    const onChange = vi.fn();
    click(props({ selected: ["wheated-bourbon/high-wheat"], onChange }), "wheated-bourbon/medium-wheat");
    expect(onChange).toHaveBeenCalledWith(["wheated-bourbon/medium-wheat", "wheated-bourbon/high-wheat"]);
  });

  it("ticks a mixed family fully, and unticks a ticked one", () => {
    const onChange = vi.fn();
    click(props({ selected: ["wheated-bourbon/medium-wheat"], onChange }), "wheated-bourbon");
    expect(onChange).toHaveBeenLastCalledWith(["wheated-bourbon"]);
    click(props({ selected: ["wheated-bourbon"], onChange }), "wheated-bourbon");
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("unticks a family whose styles were each ticked one by one", () => {
    const onChange = vi.fn();
    const all = ["wheated-bourbon/traditional-wheat", "wheated-bourbon/medium-wheat", "wheated-bourbon/none"];
    expect(byName(props({ selected: all }), "Wheated Bourbon").checked).toBe("true");
    click(props({ selected: all, onChange }), "wheated-bourbon");
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
