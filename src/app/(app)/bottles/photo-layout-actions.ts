"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { saveBottlePhotoLayout } from "@/lib/bottles/photo-layout-store";
import type { PhotoRef } from "@/lib/bottles/photo-layout";
import type { ActionResult } from "@/lib/admin/types";

/**
 * Saves a bottle's photo order (its own photos and its label's, the first being the hero) and which label photos it hides. One
 * call replaces the whole layout, so the page always sends the complete list it is showing.
 */
export async function saveBottlePhotoLayoutAction(bottleId: number, order: PhotoRef[], hiddenLabelPhotoIds: number[]): Promise<ActionResult> {
  const user = await requireSession();
  try {
    if (!(await saveBottlePhotoLayout(user.id, bottleId, order, hiddenLabelPhotoIds))) return { ok: false, error: "That photo is gone." };
    revalidatePath(`/bottles/${bottleId}`);
    revalidatePath("/bottles");
    return { ok: true, message: "Photos saved." };
  } catch (error: unknown) {
    return mapDbError(error, { singular: "Photo" });
  }
}
