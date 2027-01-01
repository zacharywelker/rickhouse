import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { CheckRow } from "../check-row";
import { StyleChecklist, StyleRows } from "../style-checklist";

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

/** The rows as a reader gets them: the name from content (hidden family prefix included), what is seen, the count, state, icon and indent. */
function rows(p: Props) {
  const html = renderToStaticMarkup(<StyleChecklist {...p} />);
  return [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs, inner]) => {
    const count = /<span class="[^"]*tabular-nums[^"]*">(\d+)<\/span>/.exec(inner!)?.[1] ?? null;
    const withoutCount = inner!.replace(/<span class="[^"]*tabular-nums[^"]*">\d+<\/span>/, "");
    return {
      role: /role="checkbox"/.exec(attrs!) ? "checkbox" : null,
      hasAriaLabel: /aria-label=/.test(attrs!),
      checked: /aria-checked="([^"]*)"/.exec(attrs!)?.[1],
      icon: /lucide-minus[^"]*opacity-100/.test(inner!) ? "minus" : /lucide-check[^"]*opacity-100/.test(inner!) ? "tick" : "blank",
      name: withoutCount.split(/<[^>]*>/).join(""),
      seen: withoutCount.replace(/<span class="sr-only">.*?<\/span>/g, "").split(/<[^>]*>/).join(""),
      count,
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

  it("names a row from its content, so the count is part of the name, and sees only the style on a style row", () => {
    const list = rows(props());
    expect(list.some((r) => r.hasAriaLabel)).toBe(false);
    expect(list.map((r) => r.seen)).toEqual(["Rye Whiskey", "Barely legal rye", "High-rye", "Wheated Bourbon", "Traditional wheat", "Medium wheat", "No style", "Rye-recipe Bourbon", "Unknown"]);
    expect(list.map((r) => r.count)).toEqual(["12", "5", "7", "14", "6", "7", "1", "88", "9"]);
  });

  it("shows no count on any row when asked not to", () => {
    const list = rows(props({ showCounts: false }));
    expect(list).toHaveLength(9);
    expect(list.map((r) => r.count)).toEqual(Array(9).fill(null));
  });

  it("ticks a family's styles when the family is ticked, and nothing else", () => {
    const list = rows(props({ selected: ["wheated-bourbon"] }));
    expect(list.map((r) => r.checked)).toEqual(["false", "false", "false", "true", "true", "true", "true", "false", "false"]);
    expect(list.map((r) => r.icon)).toEqual(["blank", "blank", "blank", "tick", "tick", "tick", "tick", "blank", "blank"]);
  });

  it("marks a family with some styles picked on their own as mixed, with a dash and not a tick", () => {
    const list = rows(props({ selected: ["wheated-bourbon/traditional-wheat", "wheated-bourbon/none"] }));
    expect(list.map((r) => r.checked)).toEqual(["false", "false", "false", "mixed", "true", "false", "true", "false", "false"]);
    expect(list.map((r) => r.icon)).toEqual(["blank", "blank", "blank", "minus", "tick", "blank", "tick", "blank", "blank"]);
  });

  it("keeps a family mixed when every one of its styles is picked on its own", () => {
    const all = ["wheated-bourbon/traditional-wheat", "wheated-bourbon/medium-wheat", "wheated-bourbon/none"];
    expect(byName(props({ selected: all }), "Wheated Bourbon")).toMatchObject({ checked: "mixed", icon: "minus" });
  });

  it("lists a picked token that no label has with a count of 0, in catalog order", () => {
    const list = rows(props({ selected: ["wheated-bourbon/high-wheat", "malt-100"] }));
    const names = list.map((r) => r.name);
    expect(names.indexOf("100% Malt")).toBeLessThan(names.indexOf("Rye Whiskey"));
    expect(byName(props({ selected: ["malt-100"] }), "100% Malt")).toMatchObject({ checked: "true", count: "0" });
    expect(names.indexOf("Wheated Bourbon · Medium wheat")).toBeLessThan(names.indexOf("Wheated Bourbon · High wheat"));
    expect(byName(props({ selected: ["wheated-bourbon/high-wheat"] }), "Wheated Bourbon · High wheat")).toMatchObject({ checked: "true", count: "0", seen: "High wheat" });
  });

  it("lists a picked style whose whole family is missing alone, with its full name, and invents no family row", () => {
    const only = props({ facets: [{ token: "unknown", count: 9 }], selected: ["wheated-bourbon/medium-wheat"] });
    const list = rows(only);
    expect(list.map((r) => r.name)).toEqual(["Wheated Bourbon · Medium wheat", "Unknown"]);
    expect(list[0]).toMatchObject({ seen: "Wheated Bourbon · Medium wheat", indented: false, checked: "true", count: "0" });
  });

  it("says so when there is nothing to list", () => {
    const html = renderToStaticMarkup(<StyleChecklist {...props({ facets: [] })} />);
    expect(html).toContain("No mashbills on your labels yet.");
    expect(html).not.toContain("<button");
  });
});

describe("CheckRow", () => {
  const html = (checked: boolean | "mixed") => renderToStaticMarkup(<CheckRow checked={checked} onToggle={() => {}}>x</CheckRow>);
  it("shows a visible tick for checked, nothing visible for unchecked, a visible dash for mixed", () => {
    expect(html(true)).toMatch(/lucide-check[^"]*text-primary opacity-100/);
    expect(html(false)).toMatch(/lucide-check[^"]*opacity-0/);
    expect(html("mixed")).toMatch(/lucide-minus[^"]*text-primary opacity-100/);
    expect(html("mixed")).not.toContain("lucide-check");
    expect(html("mixed")).toContain('aria-checked="mixed"');
  });
});

/** Calls the hook-free rows and returns each row's toggle handler by token. */
function handlers(p: Parameters<typeof StyleRows>[0]) {
  const found = new Map<string, () => void>();
  const walk = (node: React.ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement(child)) return;
      const el = child as React.ReactElement<{ onToggle?: () => void; children?: React.ReactNode }>;
      if (typeof el.props.onToggle === "function" && el.key !== null) found.set(String(el.key), el.props.onToggle);
      walk(el.props.children);
    });
  };
  walk(StyleRows(p));
  return found;
}
const click = (picked: string[], token: string, over: { facets?: typeof facets } = {}) => {
  const onPick = vi.fn();
  handlers({ facets: over.facets ?? facets, picked, onPick, showCounts: true }).get(token)!();
  return onPick;
};

describe("StyleRows clicks", () => {
  it("hands over picks in catalog order, not click order", () => {
    expect(click(["wheated-bourbon"], "rye-whiskey")).toHaveBeenCalledWith(["rye-whiskey", "wheated-bourbon"]);
  });

  it("unticking one style under a ticked family keeps its siblings, including No style", () => {
    expect(click(["wheated-bourbon"], "wheated-bourbon/medium-wheat")).toHaveBeenCalledWith(["wheated-bourbon/traditional-wheat", "wheated-bourbon/none"]);
  });

  it("unticking a style whose sibling has no facet keeps only the siblings that are listed", () => {
    const without = facets.filter((f) => f.token !== "wheated-bourbon/medium-wheat");
    expect(click(["wheated-bourbon"], "wheated-bourbon/traditional-wheat", { facets: without })).toHaveBeenCalledWith(["wheated-bourbon/none"]);
  });

  it("keeps a picked style that no label has when another style is ticked next", () => {
    expect(click(["wheated-bourbon/high-wheat"], "wheated-bourbon/medium-wheat")).toHaveBeenCalledWith(["wheated-bourbon/medium-wheat", "wheated-bourbon/high-wheat"]);
  });

  it("picks the whole family from a mixed one, in place of its styles, and clears a ticked one", () => {
    expect(click(["wheated-bourbon/traditional-wheat", "wheated-bourbon/medium-wheat", "wheated-bourbon/none"], "wheated-bourbon")).toHaveBeenCalledWith(["wheated-bourbon"]);
    expect(click(["wheated-bourbon/medium-wheat"], "wheated-bourbon")).toHaveBeenCalledWith(["wheated-bourbon"]);
    expect(click(["wheated-bourbon"], "wheated-bourbon")).toHaveBeenCalledWith([]);
  });
});
