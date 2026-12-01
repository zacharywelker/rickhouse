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

  it("asks for an MSRP on a label, with Save and Leave blank, and no NAS or gift button", () => {
    const label = { ...row, name: "Old Tom", meta: "Gin · 2 bottles", country: null };
    const html = renderToStaticMarkup(<MissingRowView tab="labels" field="msrp" row={label} />);
    expect(html).toContain('aria-label="Old Tom: no MSRP"');
    expect(html.match(/<input[^>]*name="msrp"[^>]*>/)?.[0]).toContain('aria-label="MSRP for Old Tom"');
    expect(html.match(/<input[^>]*name="msrp"[^>]*>/)?.[0]).toContain('inputMode="decimal"');
    expect(html).toContain(">Save</button>");
    expect(html).toContain(">Leave blank</button>");
    expect(html).not.toContain("It’s NAS");
    expect(html).not.toContain("It was a gift");
  });

  it("asks for a proof on a label, and shows no ABV until something is typed", () => {
    const label = { ...row, name: "Old Tom", country: null };
    const html = renderToStaticMarkup(<MissingRowView tab="labels" field="proof" row={label} />);
    expect(html).toContain('aria-label="Old Tom: no proof"');
    expect(html.match(/<input[^>]*name="proof"[^>]*>/)?.[0]).toContain('aria-label="Proof for Old Tom"');
    expect(html).toMatch(/<span[^>]*aria-live="polite"[^>]*><\/span>/);
  });

  it("asks for years and months of age on a label, with It’s NAS", () => {
    const label = { ...row, name: "Old Tom", country: null, age: { years: true, months: true, nas: true } };
    const html = renderToStaticMarkup(<MissingRowView tab="labels" field="age" row={label} />);
    expect(html).toContain('aria-label="Old Tom: no age"');
    expect(html).toContain('aria-label="Age in years for Old Tom"');
    expect(html).toContain('aria-label="Age in months for Old Tom"');
    expect(html).toContain(">It’s NAS</button>");
    expect(html).toContain(">Save</button>");
  });

  it("asks only for months of an age under a year, with no years box and no NAS button", () => {
    const agave = { ...row, name: "Blue Agave", country: null, age: { years: false, months: true, nas: false } };
    const html = renderToStaticMarkup(<MissingRowView tab="labels" field="age" row={agave} />);
    expect(html).toContain('aria-label="Blue Agave: no age"');
    expect(html).toContain('aria-label="Age in months for Blue Agave"');
    expect(html).not.toContain("Age in years");
    expect(html).not.toContain('name="ageYears"');
    expect(html).not.toContain("It’s NAS");
  });

  it("asks for the price paid for a bottle, with It was a gift and Leave blank, and no NAS", () => {
    const bottle = { ...row, name: "Eagle Rare 10", country: null, meta: "Bourbon · 1 bottle" };
    const html = renderToStaticMarkup(<MissingRowView tab="bottles" field="price" row={bottle} />);
    expect(html).toContain('aria-label="Eagle Rare 10: no price paid"');
    expect(html.match(/<input[^>]*name="pricePaid"[^>]*>/)?.[0]).toContain('aria-label="Price paid for Eagle Rare 10"');
    expect(html).toContain(">It was a gift</button>");
    expect(html).toContain(">Leave blank</button>");
    expect(html).not.toContain("It’s NAS");
  });

  it("offers the owner's stores in a select, after a disabled placeholder", () => {
    const bottle = { ...row, name: "Eagle Rare 10", country: null, meta: "Bourbon · 1 bottle" };
    const stores = [
      { id: 3, name: "Binny's" },
      { id: 9, name: "Total Wine" },
    ];
    const html = renderToStaticMarkup(<MissingRowView tab="bottles" field="store" row={bottle} stores={stores} />);
    expect(html).toContain('aria-label="Eagle Rare 10: no store"');
    const select = html.match(/<select[\s\S]*?<\/select>/)?.[0] ?? "";
    expect(select).toContain('name="storeId"');
    expect(select).toContain('aria-label="Store for Eagle Rare 10"');
    const options = [...select.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)];
    expect(options.map((m) => m[2])).toEqual(["Choose a store", "Binny&#x27;s", "Total Wine"]);
    expect(options.map((m) => /value="([^"]*)"/.exec(m[1] ?? "")?.[1])).toEqual(["", "3", "9"]);
    expect(options[0]?.[1]).toContain("disabled");

    const none = renderToStaticMarkup(<MissingRowView tab="bottles" field="store" row={bottle} />);
    const noneSelect = none.match(/<select[\s\S]*?<\/select>/)?.[0] ?? "";
    expect([...noneSelect.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].map((m) => m[2])).toEqual(["Choose a store"]);
  });

  it("asks for a date acquired on a bottle, as a date box", () => {
    const bottle = { ...row, name: "Eagle Rare 10", country: null, meta: "Bourbon · 1 bottle" };
    const html = renderToStaticMarkup(<MissingRowView tab="bottles" field="date" row={bottle} />);
    expect(html).toContain('aria-label="Eagle Rare 10: no date acquired"');
    const input = html.match(/<input[^>]*name="dateAcquired"[^>]*>/)?.[0] ?? "";
    expect(input).toContain('type="date"');
    expect(input).toContain('aria-label="Date acquired for Eagle Rare 10"');
  });

  it("keeps the existing pills' group names", () => {
    const location = renderToStaticMarkup(<MissingRowView tab="distilleries" field="location" row={row} />);
    const registry = renderToStaticMarkup(<MissingRowView tab="distilleries" field="registry" row={row} />);
    const type = renderToStaticMarkup(<MissingRowView tab="finishes" field="type" row={{ ...row, country: null }} />);
    expect(location).toContain('aria-label="Acme Spirits: no location"');
    expect(registry).toContain('aria-label="Acme Spirits: no DSP or NOM number"');
    expect(type).toContain('aria-label="Acme Spirits: type not set"');
  });

  it("shows no alert on first render for any of the new fields", () => {
    const withAge = { ...row, age: { years: true, months: true, nas: true } };
    const views = [
      <MissingRowView key="msrp" tab="labels" field="msrp" row={row} />,
      <MissingRowView key="proof" tab="labels" field="proof" row={row} />,
      <MissingRowView key="age" tab="labels" field="age" row={withAge} />,
      <MissingRowView key="price" tab="bottles" field="price" row={row} />,
      <MissingRowView key="store" tab="bottles" field="store" row={row} />,
      <MissingRowView key="date" tab="bottles" field="date" row={row} />,
    ];
    for (const view of views) expect(renderToStaticMarkup(view)).not.toContain('role="alert"');
  });
});

describe("an age row with nothing to type in", () => {
  it("offers It’s NAS and Leave blank but no Save button", () => {
    const html = renderToStaticMarkup(<MissingRowView tab="labels" field="age" row={{ ...row, age: { years: false, months: false, nas: true } }} />);
    expect(html).not.toContain(">Save<");
    expect(html).toContain("It’s NAS");
    expect(html).toContain("Leave blank");
    expect(html).not.toContain('name="ageYears"');
  });
});
