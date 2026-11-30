import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ImageError, MAX_UPLOAD_BYTES, extensionForType, resolveUpload, typeForExtension } from "./images";

/**
 * A pasted photo link is downloaded once, when it is checked, and kept here until the label or bottle it is for is
 * saved, so what was previewed is exactly what is stored and the link is never fetched a second time. A file on the
 * uploads volume, no table: `staging/<owner hash>.<token>.<ext>`. Only the account that staged a photo can read or
 * remove it, and a photo that is never saved is swept after a day.
 */

export const STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DIR = "staging";
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The part of a file name that says whose it is: a hash, so any account id is safe in a file name. */
/** An account id (a number or a string). */
export type OwnerId = string | number;
const ownerKey = (ownerId: OwnerId): string => createHash("sha256").update(String(ownerId)).digest("hex").slice(0, 24);

const dir = (): string => resolveUpload(DIR);

/** Keeps the bytes for this account and returns the token that names them. */
export async function stageBytes(ownerId: OwnerId, bytes: Buffer, contentType: string): Promise<string> {
  const extension = extensionForType(contentType);
  if (!extension) throw new ImageError("The file is not an image.", "not-an-image");
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new ImageError(`Images have to be under ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB.`, "too-large");
  const token = randomUUID();
  await mkdir(dir(), { recursive: true });
  await writeFile(path.join(dir(), `${ownerKey(ownerId)}.${token}.${extension}`), bytes);
  return token;
}

/** The staged file's name for this account and token, or null when there is none (never staged, someone else's, swept, saved). */
async function find(ownerId: OwnerId, token: string): Promise<string | null> {
  if (!TOKEN.test(token)) return null;
  let names: string[];
  try {
    names = await readdir(dir());
  } catch {
    return null;
  }
  const prefix = `${ownerKey(ownerId)}.${token}.`;
  return names.find((name) => name.startsWith(prefix)) ?? null;
}

export async function readStaged(ownerId: OwnerId, token: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  const name = await find(ownerId, token);
  if (!name) return null;
  const contentType = typeForExtension(path.extname(name).slice(1));
  if (!contentType) return null;
  try {
    return { bytes: await readFile(path.join(dir(), name)), contentType };
  } catch {
    return null;
  }
}

/** Removes a staged photo. Removing one that is already gone is not an error (a double-clicked Save asks twice). */
export async function deleteStaged(ownerId: OwnerId, token: string): Promise<void> {
  const name = await find(ownerId, token);
  if (!name) return;
  try {
    await unlink(path.join(dir(), name));
  } catch (error: unknown) {
    if ((error as { code?: string }).code !== "ENOENT") throw error;
  }
}

/** Removes every staged photo older than `maxAgeMs` (a day by default), and returns how many it removed. */
export async function sweepStaged(maxAgeMs: number = STAGING_MAX_AGE_MS): Promise<number> {
  let names: string[];
  try {
    names = await readdir(dir());
  } catch {
    return 0;
  }
  const cutoff = Date.now() - maxAgeMs;
  let removed = 0;
  for (const name of names) {
    try {
      // Whole milliseconds, as Date.now() has: a file written in the same millisecond as the sweep has a time of 1000.7 against a cutoff of 1000.
      if (Math.floor((await stat(path.join(dir(), name))).mtimeMs) <= cutoff) {
        await unlink(path.join(dir(), name));
        removed += 1;
      }
    } catch {
      // Gone since it was listed: someone else swept or saved it.
    }
  }
  return removed;
}
