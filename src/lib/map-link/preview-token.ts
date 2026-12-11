import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { PINNABLE, type PinnableResource } from "@/lib/map/pinnable";
import type { Location } from "@/lib/places";
import type { MapLinkPin } from "./parse";

type Audience = { ownerId: number; resource: PinnableResource; id: number | null };
export type VerifiedImportPreview = { place: Location; pin: MapLinkPin };
type ImportPreview = Audience & VerifiedImportPreview;
const TTL_MS = 10 * 60 * 1000;

const payload = z.object({
  ownerId: z.number().int().positive(),
  resource: z.enum(PINNABLE),
  id: z.number().int().positive().nullable(),
  place: z.object({ city: z.string().nullable(), state: z.string().nullable(), country: z.string().nullable() }),
  pin: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), approximate: z.boolean() }),
  expiresAt: z.number().int(),
});

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update("rickhouse:map-link-preview:v1:").update(body).digest("base64url");
}

export function issueImportPreview(preview: ImportPreview, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...preview, expiresAt: now + TTL_MS })).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function readImportPreview(token: string, audience: Audience, secret: string, now = Date.now()): VerifiedImportPreview | null {
  if (token.length > 8192) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, signature] = [parts[0], parts[1]];
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null;

  try {
    const decoded = payload.safeParse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
    if (!decoded.success) return null;
    const preview = decoded.data;
    if (preview.expiresAt <= now || preview.ownerId !== audience.ownerId ||
      preview.resource !== audience.resource || preview.id !== audience.id) return null;
    return { place: preview.place, pin: preview.pin };
  } catch {
    return null;
  }
}
