import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth";
import { readStaged, sweepStaged } from "@/lib/photo-staging";
import { photoWarning, stageLink } from "@/lib/photo-stage-link";

/**
 * Checking a pasted photo link (design record, section 11.2). POST downloads the link once, makes sure it is a photo, keeps
 * it for this account and answers with a token and a preview address; GET serves that preview. The photo routes then save the
 * staged bytes by token, so the link is never fetched a second time. A route handler, like the other photo routes.
 */

type Staged = { ok: true; token: string; previewUrl: string } | { ok: false; warning: string };

export async function POST(request: NextRequest): Promise<NextResponse<Staged>> {
  const user = await requireSession();
  let link: unknown = null;
  try {
    link = ((await request.json()) as { url?: unknown }).url;
  } catch {
    // Not JSON: stageLink says it is not a link.
  }
  try {
    const token = await stageLink(user.id, link);
    // Housekeeping for photos that were never saved; it never holds up the answer.
    void sweepStaged().catch(() => {});
    return NextResponse.json({ ok: true, token, previewUrl: `/api/photos/stage?token=${token}` });
  } catch (error: unknown) {
    return NextResponse.json({ ok: false, warning: photoWarning(error) });
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  const user = await requireSession();
  const staged = await readStaged(user.id, request.nextUrl.searchParams.get("token") ?? "");
  if (!staged) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(staged.bytes), {
    headers: {
      "content-type": staged.contentType,
      // Only this account's own preview, never cached by a shared cache, never sniffed into something else.
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
