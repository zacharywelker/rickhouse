import { describe, expect, it } from "vitest";
import { pageFor } from "../page-link";
import type { SheetRow } from "../sheet";

const saved = (bottle: boolean): SheetRow => ({ key: "b12", label: { id: 7 }, bottle: bottle ? { id: 12 } : null }) as unknown as SheetRow;
const draft = { key: "d0", label: { id: -1 }, bottle: null, draft: { brandChosen: false } } as unknown as SheetRow;

describe("the page a row opens", () => {
  it("is the bottle's page for a bottle row", () => {
    expect(pageFor(saved(true))).toEqual({ href: "/bottles/12", label: "Open bottle page" });
  });
  it("is the label's page when the row has no bottle, as in the Labels-only view", () => {
    expect(pageFor(saved(false))).toEqual({ href: "/expressions/7", label: "Open label page" });
    expect(pageFor(saved(false))).toEqual({ href: "/expressions/7", label: "Open label page" });
  });
  it("is none for a new, unsaved row", () => {
    expect(pageFor(draft)).toBeNull();
  });
});
