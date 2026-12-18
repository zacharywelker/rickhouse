import { MAX_UPLOAD_BYTES, extensionForType, typeForExtension } from "@/lib/image-types";

export type PhotoFailure = "not-an-image" | "too-big" | "did-not-finish" | "link-unreachable" | "link-not-a-photo";

/** Spellings of an accepted extension that the stored one does not use. */
const ALIASES: Record<string, string> = { jpeg: "jpg", tif: "tiff" };

/** What the page can tell about a file before sending it: the type (or, when the browser reports none, the extension) and the size. */
export function checkFile(file: { name: string; type: string; size: number }): PhotoFailure | null {
  const extension = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  const known = file.type ? extensionForType(file.type) !== null : typeForExtension(ALIASES[extension] ?? extension) !== null;
  if (!known) return "not-an-image";
  return file.size > MAX_UPLOAD_BYTES ? "too-big" : null;
}

export function failureMessage(failure: PhotoFailure): string {
  switch (failure) {
    case "not-an-image": return "That file isn't an image.";
    case "too-big": return `That photo is over the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.`;
    case "did-not-finish": return "The upload didn't finish.";
    case "link-unreachable": return "We couldn't reach that link.";
    case "link-not-a-photo": return "That link isn't a photo.";
  }
}

/** The failure for a link the stage route refused, from the warning it answered with (a page, or something that is not an image). */
export function linkFailure(warning: string): PhotoFailure {
  return /web page|not an image/i.test(warning) ? "link-not-a-photo" : "link-unreachable";
}
