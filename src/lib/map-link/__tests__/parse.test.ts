import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseApplePlaceHtml, parseMapLink, parseProviderUrl } from "../parse";
import { fixtures } from "./fixtures/kings-county-distillery.json";

function fixture(id: string) {
  const value = fixtures.find((item) => item.id === id);
  if (!value) throw new Error(`Missing fixture ${id}`);
  return value;
}

function expectDetails(result: ReturnType<typeof parseMapLink>, provider: string, id: string, address: string | null) {
  const { expected } = fixture(id);
  expect(result).toEqual({
    kind: "details", provider,
    details: {
      name: expected.name,
      address,
      pin: {
        latitude: expected.latitude,
        longitude: expected.longitude,
        approximate: expected.approximate ?? false,
      },
    },
  });
}

describe("parseMapLink", () => {
  it("reads the Apple address-bar link", () => {
    expectDetails(parseMapLink(fixture("apple-address-bar").url), "apple", "apple-address-bar",
      "299 Sands St, Brooklyn, NY 11205, United States");
  });

  it("classifies the Apple share and bare landing URLs for resolution and reads their saved landing metadata", () => {
    const apple = fixture("apple-share");
    expect(parseMapLink(apple.url)).toEqual({ kind: "resolve", provider: "apple", url: new URL(apple.url) });
    expect(parseMapLink(apple.response!.location)).toEqual({
      kind: "resolve", provider: "apple", url: new URL(apple.response!.location),
    });
    const html = readFileSync(new URL(`./fixtures/${apple.response!.landingFixture!}`, import.meta.url), "utf8");
    expect(parseApplePlaceHtml(html)).toEqual({
      name: "Kings County Distillery",
      address: "299 Sands St, Brooklyn, NY 11205, United States",
      pin: { latitude: 40.6996254, longitude: -73.9802384, approximate: false },
    });
  });

  it("takes the Google full link's place coordinates ahead of its view centre", () => {
    expectDetails(parseMapLink(fixture("google-full").url), "google", "google-full", null);
  });

  it("classifies the Google short link for resolution and parses its saved redirect", () => {
    const google = fixture("google-short");
    expect(parseMapLink(google.url)).toEqual({ kind: "resolve", provider: "google", url: new URL(google.url) });
    expectDetails(parseMapLink(google.response!.location), "google", "google-short", null);
  });

  it("reads Bing's search title and separate address, with an approximate map centre", () => {
    expectDetails(parseMapLink(fixture("bing-full").url), "bing", "bing-full",
      "299 Sands St, Brooklyn, NY 11201, United States");
  });

  it("labels a Google centre as approximate and decodes the place name", () => {
    expect(parseMapLink("https://www.google.com/maps/place/Tea+%26+Rye/@40.5,-73.5,17z")).toEqual({
      kind: "details", provider: "google",
      details: {
        name: "Tea & Rye", address: null,
        pin: { latitude: 40.5, longitude: -73.5, approximate: true },
      },
    });
  });

  it("takes Google place coordinates only from the data segment", () => {
    const result = parseMapLink("https://www.google.com/maps/place/Name%213d40%214d50/@40.5,-73.5,17z");
    expect(result).toMatchObject({
      kind: "details",
      details: { pin: { latitude: 40.5, longitude: -73.5, approximate: true } },
    });
  });

  it.each(["91,12", "12,-181", ",", "12,NaN", "12,13,14"])("leaves a pin empty for invalid coordinates %s", (coordinate) => {
    const url = new URL(fixture("apple-address-bar").url);
    url.searchParams.set("coordinate", coordinate);
    expect(parseMapLink(url.href)).toMatchObject({
      kind: "details", details: { name: "Kings County Distillery", pin: null },
    });
  });

  it("accepts coordinates on the geographic bounds", () => {
    expect(parseMapLink("https://maps.apple.com/place?coordinate=-90%2C180")).toMatchObject({
      kind: "details", details: { pin: { latitude: -90, longitude: 180, approximate: false } },
    });
  });

  it.each([
    "https://example.com/maps/place/Test",
    "https://maps.apple.example.com/p/demo",
    "http://maps.apple.com/place?name=Demo",
    "https://maps.apple.com:8443/place?name=Demo",
    "https://demo@maps.apple.com/place?name=Demo",
  ])("rejects unapproved URLs before resolution: %s", (url) => {
    expect(parseProviderUrl(url)).toBeNull();
    expect(parseMapLink(url)).toEqual({ kind: "error", reason: "unsupported-link" });
  });

  it("distinguishes malformed input from a supported page without usable details", () => {
    expect(parseMapLink("Kings County Distillery")).toEqual({ kind: "error", reason: "invalid-link" });
    expect(parseMapLink("https://maps.apple.com/place")).toEqual({ kind: "error", reason: "unreadable-link" });
    expect(parseApplePlaceHtml('<script type="application/ld+json">{"name":"Apple Maps"}</script>')).toBeNull();
  });
});
