import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/(app)/housekeeping/missing-link-actions", () => ({
  acceptSuggestionAction: vi.fn(),
  labelPickerAction: vi.fn(),
  saveLinkChoiceAction: vi.fn(),
}));
vi.mock("@/app/(app)/housekeeping/missing-actions", () => ({ fixMissingAction: vi.fn(), leaveBlankAction: vi.fn() }));
vi.mock("@/components/expressions/label-link-pickers", () => ({ DistilleryPicker: () => null, MashbillPicker: () => null }));

import { MissingLinkRowView } from "../missing-link-row";
import type { MissingRow } from "@/lib/housekeeping/missing-queries";

const row: MissingRow = { id: 4, name: "Old Forester", meta: "Bourbon · 1 bottle", country: "USA" };

describe("MissingLinkRowView", () => {
  it("offers an accepted distillery suggestion with its evidence, and the three buttons", () => {
    const suggested: MissingRow = {
      ...row,
      suggestion: { evidence: "4 of 4 other Wild Turkey labels use Wild Turkey Distillery", accept: true },
    };
    const html = renderToStaticMarkup(<MissingLinkRowView field="distillery" row={suggested} />);
    expect(html).toContain('aria-label="Old Forester: no distillery"');
    expect(html).toContain("4 of 4 other Wild Turkey labels use Wild Turkey Distillery");
    expect(html).toContain(">Accept</button>");
    expect(html).toContain(">Choose another</button>");
    expect(html).toContain(">Leave blank</button>");
  });

  it("ties the Accept button to its evidence paragraph by id", () => {
    const suggested: MissingRow = {
      ...row,
      suggestion: { evidence: "4 of 4 other Wild Turkey labels use Wild Turkey Distillery", accept: true },
    };
    const html = renderToStaticMarkup(<MissingLinkRowView field="distillery" row={suggested} />);
    const describedBy = html.match(/<button[^>]*aria-describedby="([^"]*)"[^>]*>Accept<\/button>/)?.[1];
    expect(describedBy).toBe("4-distillery-evidence");
    expect(html.match(/<p id="([^"]*)"[^>]*>4 of 4 other Wild Turkey labels/)?.[1]).toBe(describedBy);
  });

  it("raises no alert and does not open the picker on first render", () => {
    const suggested: MissingRow = {
      ...row,
      suggestion: { evidence: "4 of 4 other Wild Turkey labels use Wild Turkey Distillery", accept: true },
    };
    const html = renderToStaticMarkup(<MissingLinkRowView field="distillery" row={suggested} />);
    expect(html).not.toContain('role="alert"');
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Choose another<\/button>/);
    expect(html).not.toContain("Reading distillery");
  });

  it("states a mashbill suggestion that cannot be accepted, with no Accept button", () => {
    const suggested: MissingRow = {
      ...row,
      name: "Elijah Craig",
      suggestion: { evidence: "The other Elijah Craig labels use 2 different mashbills", accept: false },
    };
    const html = renderToStaticMarkup(<MissingLinkRowView field="mashbill" row={suggested} />);
    expect(html).toContain('aria-label="Elijah Craig: no mashbill"');
    expect(html).toContain("The other Elijah Craig labels use 2 different mashbills");
    expect(html).not.toContain(">Accept</button>");
    expect(html).toContain(">Choose another</button>");
    expect(html).toContain(">Leave blank</button>");
  });

  it("shows no evidence and no Accept for a row without a suggestion, but keeps the other two buttons", () => {
    const html = renderToStaticMarkup(<MissingLinkRowView field="mashbill" row={{ ...row, name: "Elijah Craig" }} />);
    expect(html).toContain('aria-label="Elijah Craig: no mashbill"');
    expect(html).not.toContain("-evidence");
    expect(html).not.toContain(">Accept</button>");
    expect(html).toContain(">Choose another</button>");
    expect(html).toContain(">Leave blank</button>");
  });

  it("shows the record's name and meta line", () => {
    const html = renderToStaticMarkup(<MissingLinkRowView field="distillery" row={row} />);
    expect(html).toContain(">Old Forester</p>");
    expect(html).toContain(">Bourbon · 1 bottle</p>");
  });
});
