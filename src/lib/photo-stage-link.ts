import "server-only";
import sharp from "sharp";
import { ImageError } from "./images";
import { claimStaged, stageBytes, type Claim, type OwnerId } from "./photo-staging";
import { fetchRemoteImage } from "./remote-image";

/** Longest link taken; a pasted data blob or a page's worth of text is not a photo link. */
const MAX_LINK_LENGTH = 2000;

type Fetcher = (url: string) => Promise<{ bytes: Buffer; contentType: string }>;

/**
 * Checks a pasted link and keeps what it points at: downloads it once (through the guarded `fetchRemoteImage`), makes sure
 * every pixel decodes as an image whatever the bytes claim to be, and stages them for this account. Returns the token. Every
 * refusal is an `ImageError` with a `kind`, which `photoWarning` turns into the line shown under the photo slot.
 */
export async function stageLink(ownerId: OwnerId, link: unknown, fetcher: Fetcher = fetchRemoteImage): Promise<string> {
  const url = typeof link === "string" ? link.trim() : "";
  if (url === "" || url.length > MAX_LINK_LENGTH) throw new ImageError("That does not look like a link.", "not-a-link");
  const remote = await fetcher(url);
  try {
    // A full decode, not `metadata()`: that reads only the header, so a file cut short or corrupt after it would pass and fail later at Save.
    await sharp(remote.bytes).stats();
  } catch {
    throw new ImageError("The file is not an image.", "not-an-image");
  }
  return stageBytes(ownerId, remote.bytes, remote.contentType);
}

/** The line under the photo slot for a failed link: one of the four the design lists, or the size limit's own message. */
export function photoWarning(error: unknown): string {
  if (error instanceof ImageError) {
    switch (error.kind) {
      case "not-a-link": return "That does not look like a link.";
      case "web-page": return "The link is a web page, not a photo.";
      case "not-an-image": return "The file is not an image.";
      case "too-large": return error.message;
      default: return "Could not download the link.";
    }
  }
  return "Could not download the link.";
}

/**
 * The staged photo a save names by token, claimed: no other save can have it while this one stores it. The save calls `done()` once
 * the photo is stored, or `release()` if it fails, so it can be tried again. A token that is unknown, already used, swept, held by
 * another save or another account's is one answer: the photo is gone.
 */
export async function takeStaged(ownerId: OwnerId, token: string): Promise<Claim> {
  const claim = await claimStaged(ownerId, token);
  if (!claim) throw new ImageError("That photo is no longer available. Add it again.", "unreachable");
  return claim;
}
