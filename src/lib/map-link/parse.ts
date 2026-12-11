import { parse } from "node-html-parser";

export type MapProvider = "apple" | "google" | "bing";
export type MapLinkPin = { latitude: number; longitude: number; approximate: boolean };
export type MapLinkDetails = { name: string | null; address: string | null; pin: MapLinkPin | null };

export type ParsedMapLink =
  | { kind: "details"; provider: MapProvider; details: MapLinkDetails }
  | { kind: "resolve"; provider: "apple" | "google"; url: URL }
  | { kind: "error"; reason: "invalid-link" | "unsupported-link" | "unreadable-link" };

const providers = new Map<string, MapProvider>([
  ["maps.apple", "apple"],
  ["maps.apple.com", "apple"],
  ["google.com", "google"],
  ["www.google.com", "google"],
  ["maps.app.goo.gl", "google"],
  ["bing.com", "bing"],
  ["www.bing.com", "bing"],
]);

function providerOf(url: URL): MapProvider | undefined {
  if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
  return providers.get(url.hostname);
}

export function parseProviderUrl(input: string): URL | null {
  const url = URL.parse(input.trim());
  return url && providerOf(url) ? url : null;
}

function text(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function pinFromPair(pair: string | null, separator: string, approximate = false): MapLinkPin | null {
  const coordinates = pair?.split(separator);
  if (coordinates?.length !== 2) return null;
  const latitudeText = coordinates[0]!.trim();
  const longitudeText = coordinates[1]!.trim();
  const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
  if (!decimal.test(latitudeText) || !decimal.test(longitudeText)) return null;
  const latitude = Number(latitudeText);
  const longitude = Number(longitudeText);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude, approximate };
}

function hasDetails({ name, address, pin }: MapLinkDetails): boolean {
  return Boolean(name || address || pin);
}

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function googleDetails(url: URL): MapLinkDetails {
  const title = url.pathname.match(/^\/maps\/place\/([^/]+)/)?.[1];
  const payload = url.pathname.slice(title ? "/maps/place/".length + title.length : "/maps".length);
  const data = decoded(payload.match(/\/data=([^/]+)/)?.[1] ?? "");
  const exact = data.match(/!3d([^!/?]+)!4d([^!/?]+)/);
  const view = payload.match(/^\/@([^/,]+),([^/,]+)/);
  return {
    name: title ? text(decoded(title.replaceAll("+", " "))) : null,
    address: null,
    pin: (exact && pinFromPair(`${exact[1]},${exact[2]}`, ",")) ||
      (view && pinFromPair(`${view[1]},${view[2]}`, ",", true)),
  };
}

export function parseMapLink(input: string): ParsedMapLink {
  const url = URL.parse(input.trim());
  if (!url) return { kind: "error", reason: "invalid-link" };
  const provider = providerOf(url);
  if (!provider) return { kind: "error", reason: "unsupported-link" };
  const path = url.pathname.replace(/\/$/, "");
  const params = url.searchParams;

  let details: MapLinkDetails;
  switch (provider) {
    case "apple": {
      if (url.hostname === "maps.apple") {
        if (!/^\/p\/[^/]+$/.test(path)) return { kind: "error", reason: "unsupported-link" };
        return { kind: "resolve", provider, url };
      }
      if (path !== "/place") return { kind: "error", reason: "unsupported-link" };
      details = {
        name: text(params.get("name")),
        address: text(params.get("address")),
        pin: pinFromPair(params.get("coordinate"), ","),
      };
      if (!hasDetails(details) && text(params.get("place-id"))) return { kind: "resolve", provider, url };
      break;
    }
    case "google":
      if (url.hostname === "maps.app.goo.gl") {
        if (!/^\/[^/]+$/.test(path)) return { kind: "error", reason: "unsupported-link" };
        return { kind: "resolve", provider, url };
      }
      if (!path.startsWith("/maps/place/") && !path.startsWith("/maps/@")) {
        return { kind: "error", reason: "unsupported-link" };
      }
      details = googleDetails(url);
      break;
    case "bing":
      if (path !== "/maps" && path !== "/maps/search") return { kind: "error", reason: "unsupported-link" };
      details = {
        name: text(params.get("st")) ?? text(params.get("q")),
        address: text(params.get("sfa")),
        pin: pinFromPair(params.get("cp"), "~", true),
      };
      break;
  }

  return hasDetails(details) ? { kind: "details", provider, details } : { kind: "error", reason: "unreadable-link" };
}

export function parseApplePlaceHtml(html: string): MapLinkDetails | null {
  const page = parse(html);
  const meta = (property: string) => text(page.querySelector(`meta[property="${property}"]`)?.getAttribute("content"));
  const latitude = meta("place:location:latitude");
  const longitude = meta("place:location:longitude");
  const addressLines = page.querySelectorAll(".mw-dir-label").map(({ textContent }) => text(textContent)).filter(Boolean);
  const details: MapLinkDetails = {
    name: meta("og:title"),
    address: text([...new Set(addressLines)].join(", ")),
    pin: latitude && longitude ? pinFromPair(`${latitude},${longitude}`, ",") : null,
  };
  return hasDetails(details) ? details : null;
}
