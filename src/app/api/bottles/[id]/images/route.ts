import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { ImageError, copyToBottleImage, storeBottleImage, storeBottleImageBytes } from "@/lib/images";
import { fetchRemoteImage } from "@/lib/remote-image";
import { addLabelPhoto } from "@/lib/expressions/label-photos";
import type { Claim } from "@/lib/photo-staging";
import { takeStaged } from "@/lib/photo-stage-link";
import { housekeepingStoreOptions } from "@/lib/housekeeping/upload-options";
import type { ActionResult } from "@/lib/admin/types";

/**
 * Uploads go through a route handler rather than a Server Action: Next.js
 * 15.5's Server Action path clones the request body when middleware is
 * present (this app's auth middleware matches every route), and that clone
 * can silently drop multipart file data in production — the request still
 * completes with a 200, just with an empty FormData on the other end. A
 * route handler reads the body directly and doesn't hit that path.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse<ActionResult>> {
  const user = await requireSession();

  const { id } = await params;
  const bottleId = Number(id);
  if (!Number.isInteger(bottleId)) {
    return NextResponse.json({ ok: false, error: "That bottle is gone." }, { status: 400 });
  }

  const formData = await request.formData();
  const link = String(formData.get("imageUrl") ?? "").trim();
  // "Attach to this bottle only": the first photo does not also become the label's.
  const bottleOnly = formData.get("bottleOnly") === "1";
  const options = housekeepingStoreOptions(formData);
  // The photos in the order they were sent: files ("images") and links the page already checked and kept ("staged", stored as
  // they were previewed with no second download) mixed in the order they sit on the page, and the first is the hero.
  const incoming: Array<{ file: File } | { token: string }> = [];
  for (const [name, value] of formData.entries()) {
    if (name === "images" && value instanceof File && value.size > 0) incoming.push({ file: value });
    else if (name === "staged" && typeof value === "string" && value.trim() !== "") incoming.push({ token: value.trim() });
  }
  if (incoming.length === 0 && link === "") {
    return NextResponse.json({ ok: false, error: "No images were selected." });
  }

  // The staged photos this save holds (see claimStaged): given back if the save fails, so it can be tried again.
  const claims: Claim[] = [];
  // The ids of the photos stored, in the order they were sent, for the Add page to place them in the bottle's order. A save that
  // fails part way still says which were stored (and an error that stored nothing says nothing extra).
  const imageIds: number[] = [];
  try {
    // Checked before any file is written, so a stranger's bottle id stores nothing.
    const [owned] = await db
      .select({ expressionId: bottles.expressionId, labelPhoto: expressions.photoPath })
      .from(bottles)
      .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
      .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, user.id)))
      .limit(1);
    if (!owned) return NextResponse.json({ ok: false, error: "That bottle is gone." }, { status: 404 });

    const [existing] = await db
      .select({ count: sql<number>`count(*)::int`, maxOrder: sql<number>`coalesce(max(${bottleImages.sortOrder}), -1)::int` })
      .from(bottleImages)
      .where(eq(bottleImages.bottleId, bottleId));

    let order = (existing?.maxOrder ?? -1) + 1;
    let isFirst = (existing?.count ?? 0) === 0;

    // `release` runs once the image is in the database.
    const sources: Array<{ store: () => Promise<Awaited<ReturnType<typeof storeBottleImage>>>; release?: () => Promise<void> }> = incoming.map((item) => {
      if ("file" in item) return { store: () => storeBottleImage(item.file, options) };
      let held: Claim | undefined;
      return {
        store: async () => {
          held = await takeStaged(user.id, item.token);
          claims.push(held);
          return storeBottleImageBytes(held.bytes, held.contentType, options);
        },
        release: async () => { await held?.done(); },
      };
    });
    if (link !== "") {
      sources.push({
        store: async () => {
          const remote = await fetchRemoteImage(link);
          return storeBottleImageBytes(remote.bytes, remote.contentType, options);
        },
      });
    }

    let last: { photoThumb: string; photoIsCutout: boolean; imageId: number } | null = null;
    let labelCopyThumb: string | undefined;
    for (const { store, release } of sources) {
      const stored = await store();
      const [row] = await db.insert(bottleImages).values({
        bottleId,
        filePath: stored.filePath,
        thumbPath: stored.thumbPath,
        isCutout: stored.isCutout,
        isPrimary: isFirst,
        // The hero photo is always the catalog photo; everything else is life.
        kind: isFirst ? "catalog" : "life",
        sortOrder: order,
      }).returning({ id: bottleImages.id });
      if (row) {
        last = { photoThumb: stored.thumbPath, photoIsCutout: stored.isCutout, imageId: row.id };
        imageIds.push(row.id);
      }
      // A label with no photo yet takes its first bottle photo, so the two
      // never need linking by hand. A copy, so deleting one leaves the other.
      if (isFirst && !owned.labelPhoto && !bottleOnly) {
        const labelCopy = await copyToBottleImage(stored.filePath);
        labelCopyThumb = labelCopy.thumbPath;
        await addLabelPhoto(user.id, owned.expressionId, labelCopy);
        revalidatePath(`/expressions/${owned.expressionId}`);
      }
      await release?.();
      order += 1;
      isFirst = false;
    }

    revalidatePath(`/bottles/${bottleId}`);
    revalidatePath("/bottles");
    return NextResponse.json({ ok: true, message: `${sources.length} image${sources.length === 1 ? "" : "s"} added.`, ...last, imageIds, ...(labelCopyThumb ? { labelCopyThumb } : {}) });
  } catch (error: unknown) {
    // Whatever was not stored is given back (one already done is gone, and giving it back is a no-op).
    await Promise.all(claims.map((claim) => claim.release()));
    // Said only when some were stored (a failure part way), so every other error reads as it always did.
    const stored = imageIds.length > 0 ? { imageIds } : {};
    if (error instanceof ImageError) return NextResponse.json({ ok: false, error: error.message, ...stored });
    return NextResponse.json({ ...mapDbError(error, { singular: "Image" }), ...stored });
  }
}
