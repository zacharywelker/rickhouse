import "server-only";

import { guardedFetch } from "../guarded-network";
import { parseApplePlaceHtml, parseMapLink, type MapLinkDetails, type MapProvider } from "./parse";

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 5_000;
const APPLE_BODY_LIMIT = 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

type Result =
  | { ok: true; provider: MapProvider; details: MapLinkDetails }
  | { ok: false; message: string };

// Accept both Node's web streams and Undici's streams by using only the reader operations needed here.
type MapBody = {
  cancel(): Promise<void>;
  getReader(): {
    read(): Promise<{ done: true; value?: unknown } | { done: false; value: Uint8Array }>;
    cancel(): Promise<void>;
    releaseLock(): void;
  };
};
type MapResponse = Pick<Response, "status" | "ok"> & { headers: Pick<Headers, "get">; body: MapBody | null };
type FetchResponse = (url: URL, init: {
  redirect: "manual";
  signal: AbortSignal;
  headers: Record<string, string>;
}) => Promise<MapResponse>;

function discard(body: MapResponse["body"]) {
  void body?.cancel().catch(() => {});
}

async function readAppleHtml(body: NonNullable<MapResponse["body"]>, signal: AbortSignal): Promise<string | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  let done = false;
  let bytes = 0;
  let html = "";

  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    while (!done) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) {
        done = true;
      } else {
        bytes += chunk.value.byteLength;
        if (bytes > APPLE_BODY_LIMIT) return null;
        html += decoder.decode(chunk.value, { stream: true });
      }
    }
    return html + decoder.decode();
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!done) cancel();
    reader.releaseLock();
  }
}

export async function resolveMapLink(
  input: string,
  { fetchResponse = guardedFetch }: { fetchResponse?: FetchResponse } = {},
): Promise<Result> {
  let current = parseMapLink(input);
  if (current.kind === "error") {
    const message = current.reason === "invalid-link" ? "That doesn't look like a link."
      : current.reason === "unsupported-link" ? "Paste a Google Maps, Apple Maps, or Bing Maps place link."
      : "Couldn't read this maps link. Check the link or enter the place by hand.";
    return { ok: false, message };
  }
  if (current.kind === "details") return { ok: true, provider: current.provider, details: current.details };

  const provider = current.provider;
  const failure: Result = {
    ok: false,
    message: provider === "apple"
      ? "Couldn't read this Apple link. Paste the one from your address bar instead."
      : "Couldn't read this Google Maps link. Paste the full place link instead.",
  };
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      signal.throwIfAborted();
      const { url } = current;
      const response = await fetchResponse(url, {
        redirect: "manual",
        signal,
        headers: { Accept: "text/html", "User-Agent": "Rickhouse/1.0 (maps link import)" },
      });
      if (signal.aborted) {
        discard(response.body);
        return failure;
      }
      if (REDIRECT_STATUSES.has(response.status)) {
        discard(response.body);
        const location = response.headers.get("location");
        const destination = location && URL.parse(location, url);
        if (hop === MAX_REDIRECTS || !destination) return failure;

        const next = parseMapLink(destination.href);
        if (next.kind === "error" || next.provider !== provider) return failure;
        if (next.kind === "details") return { ok: true, provider, details: next.details };
        current = next;
        continue;
      }

      const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (!response.ok || url.hostname !== "maps.apple.com" || contentType !== "text/html" || !response.body) {
        discard(response.body);
        return failure;
      }

      const html = await readAppleHtml(response.body, signal);
      const details = html && parseApplePlaceHtml(html);
      return details ? { ok: true, provider, details } : failure;
    }
  } catch {
    return failure;
  }
  return failure;
}
