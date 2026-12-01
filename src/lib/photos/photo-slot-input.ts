/**
 * The small decisions the photo slot makes about what it was given, kept apart from the component so they can be tested
 * without a browser: is this text a link, is the cursor in a field, which of these files are images.
 */

export type TextKind = { kind: "link"; url: string } | { kind: "text" } | { kind: "empty" };

/** A paste or drop of plain text: an http(s) link (the first line of it), some other text, or nothing. */
export function classifyText(text: string): TextKind {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "empty" };
  const first = trimmed.split(/\r?\n/, 1)[0]!.trim();
  if (/\s/.test(first)) return { kind: "text" };
  try {
    const url = new URL(first);
    return url.protocol === "http:" || url.protocol === "https:" ? { kind: "link", url: first } : { kind: "text" };
  } catch {
    return { kind: "text" };
  }
}

type Target = { tagName?: string; type?: string; isContentEditable?: boolean } | null;

/** Input types that take no typing, so a paste with one focused is a paste into the page, not into a field. */
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "image", "file", "range", "color", "hidden"]);

/** Whether the cursor is in something you type in. ⌘V / Ctrl+V is ignored there, so pasting into Brand or Name never adds a photo. */
export function isTypingTarget(target: Target): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NOT_TEXT.has((target.type ?? "text").toLowerCase());
  return false;
}

/** The images among some files, in order. */
export function imageFiles(files: ArrayLike<File>): File[] {
  return Array.from(files).filter((file) => file.type.startsWith("image/"));
}

let counter = 0;
/** An id for a photo in the list. Not `crypto.randomUUID`, which a page served over plain http does not have. */
export function newPhotoId(): string {
  counter += 1;
  return `photo-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 8)}`;
}
