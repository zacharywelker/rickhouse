import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/(app)/housekeeping/missing-actions", () => ({ fixMissingAction: vi.fn(), leaveBlankAction: vi.fn() }));

import { MissingRowView } from "../missing-row";
import type { MissingRow } from "@/lib/housekeeping/missing-queries";

const row: MissingRow = { id: 4, name: "Acme Spirits", meta: "Used by 3 bottles", country: "USA" };

describe("MissingRowView", () => {
  it("asks for a city and state for a distillery, with Save and Leave blank, and no online button", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="distilleries" field="location" row={row} />);
    expect(html).toContain('aria-label="Acme Spirits: no location"');
    expect(html).toContain('name="city"');
    expect(html).toContain('aria-label="City for Acme Spirits"');
    expect(html).toContain('name="state"');
    expect(html).toContain('aria-label="State for Acme Spirits"');
    expect(html).toContain(">Save</button>");
    expect(html).toContain(">Leave blank</button>");
    expect(html).toContain("Used by 3 bottles");
    expect(html).not.toContain("It’s online");
  });

  it("offers It’s online for a store's location", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="stores" field="location" row={{ ...row, name: "Corner Shop", country: null }} />);
    expect(html).toContain('aria-label="Corner Shop: no location"');
    expect(html).toContain('aria-label="City for Corner Shop"');
    expect(html).toContain(">Save</button>");
    expect(html).toContain(">It’s online</button>");
    expect(html).toContain(">Leave blank</button>");
  });

  it("asks for a DSP number for a US distillery", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="distilleries" field="registry" row={row} />);
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toContain('name="number"');
    expect(html).toContain('aria-label="DSP number for Acme Spirits"');
    expect(html).toContain('aria-label="Acme Spirits: no DSP or NOM number"');
  });

  it("asks for a NOM number for a Mexican distillery", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="distilleries" field="registry" row={{ ...row, country: "Mexico" }} />);
    expect(html).toContain('name="number"');
    expect(html).toContain('aria-label="NOM number for Acme Spirits"');
    expect(html).not.toContain("DSP number");
  });

  it("offers the finish types, with a disabled placeholder and no Other", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="finishes" field="type" row={{ ...row, name: "Charred Oak", country: null }} />);
    const select = html.match(/<select[\s\S]*?<\/select>/)?.[0] ?? "";
    expect(select).toContain('name="finishType"');
    expect(select).toContain('aria-label="Type for Charred Oak"');
    const options = [...select.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)];
    expect(options.map((m) => m[2])).toEqual(["Choose a type", "Wood", "Wine", "Fortified", "Beer", "Spirit"]);
    expect(options[0]?.[1]).toContain("disabled");
    expect(html).not.toContain(">Other<");
    expect(html).toContain(">Leave as Other</button>");
    expect(html).toContain('aria-label="Charred Oak: type not set"');
  });

  it("shows no error on first render, and every control is enabled", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="distilleries" field="location" row={row} />);
    expect(html).not.toContain('role="alert"');
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
    expect(html).not.toMatch(/<input[^>]*\sdisabled=""/);
  });
});
