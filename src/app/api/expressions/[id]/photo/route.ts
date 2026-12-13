import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { ImageError, deleteStoredImage, storeBottleImage, storeBottleImageBytes } from "@/lib/images";
import { addLabelPhoto } from "@/lib/expressions/label-photos";
import { fetchRemoteImage } from "@/lib/remote-image";
import type { Claim } from "@/lib/photo-staging";
import { takeStaged } from "@/lib/photo-stage-link";
import { housekeepingStoreOptions } from "@/lib/housekeeping/upload-options";
import type { ActionResult } from "@/lib/admin/types";

/**
 * Adds a photo to a label's gallery, uploaded or fetched from a link. The newest photo becomes the hero (so the phone's "Replace
 * the label photo", which sends no `hero` field, still changes what it shows); `hero=0` adds it without taking the hero from the
 * current one (the add page, for the label photos it did not flag). The old photo stays in the gallery. A route handler for the same reason as bottles/[id]/images. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse<ActionResult>> {
  const user = await requireSession();

  const { id } = await params;
  const expressionId = Number(id);
  if (!Number.isInteger(expressionId)) {
    return NextResponse.json({ ok: false, error: "That label is gone." }, { status: 400 });
  }

  const formData = await request.formData();
  const file = formData.get("photo");
  const link = String(formData.get("imageUrl") ?? "").trim();
  // A link the page already checked and kept (POST /api/photos/stage): stored as it was previewed, with no second download.
  const staged = String(formData.get("staged") ?? "").trim();
  const options = housekeepingStoreOptions(formData);
  const hero = String(formData.get("hero") ?? "") !== "0";
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (!upload && link === "" && staged === "") return NextResponse.json({ ok: false, error: "No image was selected." });

  // The staged photo this save holds (see claimStaged): given back if the save fails, so it can be tried again.
  let claim: Claim | null = null;
  try {
    // Checked before anything is downloaded or written, so a stranger's label id costs nothing.
    const [owned] = await db
      .select({ id: expressions.id })
      .from(expressions)
      .where(and(eq(expressions.id, expressionId), eq(expressions.ownerId, user.id)))
      .limit(1);
    if (!owned) return NextResponse.json({ ok: false, error: "That label is gone." }, { status: 404 });

    let stored;
    if (upload) stored = await storeBottleImage(upload, options);
    else if (staged !== "") {
      claim = await takeStaged(user.id, staged);
      stored = await storeBottleImageBytes(claim.bytes, claim.contentType, options);
    } else {
      const remote = await fetchRemoteImage(link);
      stored = await storeBottleImageBytes(remote.bytes, remote.contentType, options);
    }
    const added = await addLabelPhoto(user.id, expressionId, stored, { hero });
    if (!added) {
      // The label went between the check and the add: nothing may be left behind, and the staged copy goes back.
      await deleteStoredImage(stored.filePath, stored.thumbPath);
      await claim?.release();
      return NextResponse.json({ ok: false, error: "That label is gone." }, { status: 404 });
    }
    // The gallery holds the new file, so the staged copy has done its job.
    await claim?.done();

    revalidatePath(`/expressions/${expressionId}`);
    return NextResponse.json({ ok: true, message: "Label photo added.", photoThumb: stored.thumbPath, photoIsCutout: stored.isCutout, photoId: added.id });
  } catch (error: unknown) {
    await claim?.release();
    if (error instanceof ImageError) return NextResponse.json({ ok: false, error: error.message });
    return NextResponse.json(mapDbError(error, { singular: "Label" }));
  }
}
