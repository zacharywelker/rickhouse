/** Formats sharp can read that a browser can display. Kept apart from images.ts (server only) so the page can check a file before it is sent. */
const ACCEPTED = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/avif", "avif"],
  ["image/heic", "heic"],
  ["image/heif", "heif"],
  // TTB's label scans (SPEC M11) are mostly JPEG, but older ones are GIF or TIFF.
  ["image/gif", "gif"],
  ["image/tiff", "tiff"],
]);

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** The file extension a stored image of this type gets, or null for a type that is not accepted. */
export function extensionForType(contentType: string): string | null {
  return ACCEPTED.get(contentType.toLowerCase()) ?? null;
}

/** The type of an accepted extension (the reverse of `extensionForType`), or null. */
export function typeForExtension(extension: string): string | null {
  for (const [type, known] of ACCEPTED) if (known === extension.toLowerCase()) return type;
  return null;
}

/** Spellings of an accepted extension that the stored one does not use. */
const ALIASES: Record<string, string> = { jpeg: "jpg", tif: "tiff" };

/** The accepted type a file name's extension stands for (`IMG_1.HEIC` is image/heic), or null. For a browser that reports no type. */
export function typeForFileName(name: string): string | null {
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return typeForExtension(ALIASES[extension] ?? extension);
}
