import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { ImageError, copyToBottleImage, storeBottleImage, storeBottleImageBytes } from "@/lib/images";
import { fetchRemoteImage } from "@/lib/remote-image";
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
  const files = formData.getAll("images").filter((entry): entry is File => entry instanceof File && entry.size > 0);
  const link = String(formData.get("imageUrl") ?? "").trim();
  const options = housekeepingStoreOptions(formData);
  if (files.length === 0 && link === "") {
    return NextResponse.json({ ok: false, error: "No images were selected." });
  }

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

    const sources: Array<() => Promise<Awaited<ReturnType<typeof storeBottleImage>>>> = files.map(
      (file) => () => storeBottleImage(file, options),
    );
    if (link !== "") {
      sources.push(async () => {
        const remote = await fetchRemoteImage(link);
        return storeBottleImageBytes(remote.bytes, remote.contentType, options);
      });
    }

    let last: { thumb: string; imageId: number } | null = null;
    let labelCopyThumb: string | undefined;
    for (const store of sources) {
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
      if (row) last = { thumb: stored.thumbPath, imageId: row.id };
      // A label with no photo yet takes its first bottle photo, so the two
      // never need linking by hand. A copy, so deleting one leaves the other.
      if (isFirst && !owned.labelPhoto) {
        const labelCopy = await copyToBottleImage(stored.filePath);
        labelCopyThumb = labelCopy.thumbPath;
        await db
          .update(expressions)
          .set({ photoPath: labelCopy.filePath, photoThumbPath: labelCopy.thumbPath, photoIsCutout: labelCopy.isCutout })
          .where(and(eq(expressions.id, owned.expressionId), eq(expressions.ownerId, user.id)));
        revalidatePath(`/expressions/${owned.expressionId}`);
      }
      order += 1;
      isFirst = false;
    }

    revalidatePath(`/bottles/${bottleId}`);
    revalidatePath("/bottles");
    return NextResponse.json({ ok: true, message: `${sources.length} image${sources.length === 1 ? "" : "s"} added.`, ...(last ? { photoThumb: last.thumb, imageId: last.imageId } : {}), ...(labelCopyThumb ? { labelCopyThumb } : {}) });
  } catch (error: unknown) {
    if (error instanceof ImageError) return NextResponse.json({ ok: false, error: error.message });
    return NextResponse.json(mapDbError(error, { singular: "Image" }));
  }
}
