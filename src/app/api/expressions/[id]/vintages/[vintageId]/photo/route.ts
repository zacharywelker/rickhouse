import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { expressionReleases } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { ImageError, deleteStoredImage, storeBottleImage, storeBottleImageBytes } from "@/lib/images";
import { fetchRemoteImage } from "@/lib/remote-image";
import { housekeepingStoreOptions } from "@/lib/housekeeping/upload-options";
import { releaseById } from "@/lib/releases-store";
import type { ActionResult } from "@/lib/admin/types";

/** A release's own label photo, uploaded or fetched from a link. Same shape as the label's photo route. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; vintageId: string }> },
): Promise<NextResponse<ActionResult>> {
  const user = await requireSession();

  const { vintageId: raw } = await params;
  const releaseId = Number(raw);
  const gone = NextResponse.json<ActionResult>({ ok: false, error: "That vintage is gone." }, { status: 404 });
  if (!Number.isInteger(releaseId)) return gone;

  const formData = await request.formData();
  const file = formData.get("photo");
  const link = String(formData.get("imageUrl") ?? "").trim();
  const options = housekeepingStoreOptions(formData);
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (!upload && link === "") return NextResponse.json({ ok: false, error: "No image was selected." });

  try {
    // Owned through its label; anyone else's release is simply not found.
    const release = await releaseById(releaseId, user.id);
    if (!release) return gone;

    let stored;
    if (upload) stored = await storeBottleImage(upload, options);
    else {
      const remote = await fetchRemoteImage(link);
      stored = await storeBottleImageBytes(remote.bytes, remote.contentType, options);
    }
    await db
      .update(expressionReleases)
      .set({ photoPath: stored.filePath, photoThumbPath: stored.thumbPath, photoIsCutout: stored.isCutout })
      .where(eq(expressionReleases.id, releaseId));
    if (release.photoPath) await deleteStoredImage(release.photoPath, release.photoThumbPath);

    revalidatePath(`/expressions/${release.expressionId}`);
    revalidatePath(`/expressions/${release.expressionId}/vintages/${releaseId}`);
    return NextResponse.json({ ok: true, message: "Vintage photo set.", photoThumb: stored.thumbPath, photoIsCutout: stored.isCutout });
  } catch (error: unknown) {
    if (error instanceof ImageError) return NextResponse.json({ ok: false, error: error.message });
    return NextResponse.json(mapDbError(error, { singular: "Vintage" }));
  }
}
