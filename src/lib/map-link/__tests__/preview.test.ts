import { describe, expect, it, vi } from "vitest";
import { placeFromAddress } from "../address";
import { proposeMapImport, type ImportDetails, type ImportFields } from "../merge";
import { issueImportPreview, readImportPreview } from "../preview-token";

vi.mock("server-only", () => ({}));

const blank: ImportFields = { name: "", city: "", state: "", country: "" };
const place = { city: "Brooklyn", state: "New York", country: "USA" };
const pin = { latitude: 40.6996011, longitude: -73.9802022, approximate: false };
const details: ImportDetails = { name: "Kings County Distillery", place, pin };

describe("map import proposal", () => {
  it.each(["11205", "11201"])("reads the city, state, and country from the supplied address with ZIP %s", (zip) => {
    expect(placeFromAddress(`299 Sands St, Brooklyn, NY ${zip}, United States`)).toEqual(place);
  });

  it("keeps an unambiguous city and state when the US address omits the street", () => {
    const imported = placeFromAddress("Brooklyn, NY 11205, United States");
    expect(imported).toEqual(place);
    expect(proposeMapImport({ ...blank, city: "Albany" }, { ...details, place: imported }, {})).toMatchObject({
      values: { name: details.name, ...place }, pin,
    });
    expect(placeFromAddress("NY 11205, United States")).toEqual({ city: null, state: "New York", country: "USA" });
  });

  it("keeps an explicit recognized country when the rest of the address is uncertain", () => {
    expect(placeFromAddress("44 King St, Toronto, Ontario, Canada")).toEqual({ city: null, state: null, country: "Canada" });
    expect(placeFromAddress("44 King St, Toronto")).toEqual({ city: null, state: null, country: null });
  });

  it("leaves uncertain addresses empty", () => {
    expect(placeFromAddress("299 Sands St")).toEqual({ city: null, state: null, country: null });
    expect(placeFromAddress("299 Sands St, Brooklyn, United States")).toEqual({ city: null, state: null, country: "USA" });
  });

  it("replaces existing name and place fields with values from the link", () => {
    const current = { name: "Picker Name", city: "Toronto", state: "Ontario", country: "Canada" };
    expect(proposeMapImport(current, details, {})).toEqual({
      values: { name: details.name, ...place }, updated: ["name", "city", "state", "country"], pin,
    });
  });

  it("keeps fields the link does not supply", () => {
    const current = { ...blank, name: "Existing name", city: "Brooklyn", state: "New York" };
    const partial = { name: null, place: { city: null, state: null, country: "USA" }, pin };
    expect(proposeMapImport(current, partial, {})).toEqual({
      values: { ...current, country: "USA" }, updated: ["country"], pin,
    });
  });

  it("updates only the name for an online store", () => {
    expect(proposeMapImport({ ...blank, name: "Previous name" }, details, { online: true })).toEqual({
      values: { ...blank, name: details.name }, updated: ["name"], pin: null,
    });
  });
});

describe("map import preview token", () => {
  const audience = { ownerId: 7, resource: "stores", id: 42 } as const;
  const secret = "test-only-secret-for-an-import-preview";
  const preview = { ...audience, place, pin };
  const token = () => issueImportPreview(preview, secret, 1_000);
  it("recovers the signed place and coordinates for the matching target", () => {
    expect(readImportPreview(token(), audience, secret, 2_000)).toEqual({ place, pin });
  });
  it("rejects a different owner, resource, or target", () => {
    for (const wrong of [{ ...audience, ownerId: 8 }, { ...audience, resource: "companies" as const }, { ...audience, id: null }]) {
      expect(readImportPreview(token(), wrong, secret, 2_000)).toBeNull();
    }
  });
  it("rejects changed content and expired tokens", () => {
    const original = token();
    const [body, signature] = original.split(".");
    const changed = Buffer.from(JSON.stringify({ ...preview, pin: { ...pin, latitude: 20 } })).toString("base64url");
    expect(changed).not.toBe(body);
    expect(readImportPreview(`${changed}.${signature}`, audience, secret, 2_000)).toBeNull();
    expect(readImportPreview(original, audience, secret, 601_000)).toBeNull();
  });
});
