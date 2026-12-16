import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BottleTabs } from "../bottle-tabs";
import type { TabBottle } from "@/lib/bottles/tab-title";

const b = (id: number, over: Partial<TabBottle> = {}): TabBottle => ({ id, pickName: null, barrelNumber: null, batch: null, storeName: null, pricePaid: null, ...over });
const render = (props: Partial<React.ComponentProps<typeof BottleTabs>>) =>
  renderToStaticMarkup(<BottleTabs bottles={[b(1, { pickName: "Store pick", storeName: "Binny's, Chicago", pricePaid: "45" }), b(2)]} selected={1} addHref="/bottles/add?expression=9" onSelect={() => {}} {...props} />);

describe("the bottle tabs", () => {
  it("is a tablist with one tab per bottle, the selected one marked, and the add link last", () => {
    const html = render({});
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toContain("Store pick");
    expect(html).toContain("Binny&#x27;s · $45");
    expect(html).toContain("Bottle #2");
    expect(html.indexOf("+ Add a bottle of this")).toBeGreaterThan(html.indexOf("Bottle #2"));
  });
  it("shows a New bottle tab instead of the add link", () => {
    const html = render({ selected: "new" });
    expect(html).toContain("New bottle");
    expect(html).toContain("Not saved yet");
    expect(html).not.toContain("Add a bottle of this");
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  });
  it("marks the bottle moving here, and drops the link when there is no href", () => {
    const html = render({ selected: null, movingHere: 2, addHref: null });
    expect(html).toContain("Moving here");
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).not.toContain("Add a bottle of this");
  });
});
