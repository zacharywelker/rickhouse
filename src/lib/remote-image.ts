import "server-only";
import { guardedFetch, PrivateAddressError } from "./guarded-network";
import { ImageError, MAX_UPLOAD_BYTES } from "./images";

export { isPrivateAddress } from "./guarded-network";

/**
 * Downloads a photo from a link someone pasted. The server makes the request,
 * so it must never be steered at the machines around it (the router, this
 * app's own database, cloud metadata): only http(s), and every address the
 * name resolves to is checked, including after each redirect.
 */

const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 4;

export async function fetchRemoteImage(input: string): Promise<{ bytes: Buffer; contentType: string }> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new ImageError("That does not look like a link.", "not-a-link");
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new ImageError("Only http and https links work.", "not-a-link");
    let response;
    try {
      response = await guardedFetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: "image/*", "user-agent": "Rickhouse/1.0 (photo import)" },
      });
    } catch (error: unknown) {
      const cause = (error as { cause?: unknown }).cause;
      const denied = cause instanceof PrivateAddressError ? cause : error;
      if (denied instanceof PrivateAddressError) throw new ImageError(denied.message, "unreachable");
      throw new ImageError("Could not download that link.", "unreachable");
    }

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) throw new ImageError("That link redirected nowhere.", "unreachable");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ImageError(`That link answered ${response.status}.`, "unreachable");
    }

    const contentType = (response.headers.get("content-type") ?? "").split(";", 1)[0]!.trim().toLowerCase();
    if (!contentType.startsWith("image/")) {
      await response.body?.cancel();
      throw new ImageError("That link is not a direct link to an image.", "web-page");
    }

    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body!) {
      size += chunk.byteLength;
      if (size > MAX_UPLOAD_BYTES) throw new ImageError(`Images have to be under ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB.`, "too-large");
      chunks.push(Buffer.from(chunk));
    }
    return { bytes: Buffer.concat(chunks), contentType };
  }
  throw new ImageError("That link redirected too many times.", "unreachable");
}
