"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { killBottleAction } from "@/app/(app)/bottles/actions";
import { requireSession } from "@/lib/auth";
import { updateBottle } from "@/lib/bottles/state";
import { tastingSchema, tastingPatchSchema } from "@/lib/expressions/schema";
import { fillWords } from "@/lib/journal/fill";
import { bottlePatch, type JournalSave, type SaveResult } from "@/lib/journal/save";
import { journalPickById, journalPickHits, journalPickRows, type PickLabelWithWheel } from "@/lib/nav-search/journal-pick";
import { loadBottleVariants, loadPickPhotos } from "@/lib/nav-search/journal-pick-load";
import { loadNavSearchData } from "@/lib/nav-search/load";
import { createTasting, deleteTastingReturning, updateTasting, type TastingResult } from "@/lib/tastings";
import { categoryWheels } from "@/lib/tasting-wheel-for";

/** What is safe to log of a thrown error: its message and code, never the error itself (database errors can embed bound values such as notes). */
function safeSummary(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? ` [${error.code}]` : "";
  return (error instanceof Error ? error.message.slice(0, 200) : "unknown") + code;
}

const positiveId = z.number().int().positive().max(2_147_483_647);
const saveGuard = z.object({
  editId: positiveId.nullable(),
  labelId: positiveId,
  bottle: z.object({ dateOpened: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).passthrough().nullable(),
});

/** Label and bottle choices for the signed-in account's journal. */
export async function journalPickAction(query: string): Promise<PickLabelWithWheel[]> {
  const user = await requireSession();
  const wheels = await categoryWheels();
  const data = await loadNavSearchData(user.id);
  const hits = journalPickHits(data, query.trim().slice(0, 100));
  return journalPickRows(data, hits, await loadBottleVariants(user.id), await loadPickPhotos(user.id, hits.map((hit) => hit.id)))
    .map((label) => ({ ...label, wheel: wheels.get(label.categoryId) ?? null }));
}

/** One label with its bottles, for "Pour another"; null when the label is gone. */
export async function journalLabelAction(labelId: number): Promise<PickLabelWithWheel | null> {
  const user = await requireSession();
  const label = journalPickById(await loadNavSearchData(user.id), labelId, await loadBottleVariants(user.id), await loadPickPhotos(user.id, [labelId]));
  return label ? { ...label, wheel: (await categoryWheels()).get(label.categoryId) ?? null } : null;
}

/** Save the tasting first, then report any bottle failure without losing the pour. */
export async function savePourAction(input: JournalSave): Promise<SaveResult> {
  const user = await requireSession();
  if (!saveGuard.safeParse(input).success) return { ok: false, part: "tasting", tastingSaved: false, error: "Check the fields." };
  const tasting = { ...input, expressionId: input.labelId, rating: input.rating ?? "" };
  let result: TastingResult;
  if (input.editId === null) {
    const parsed = tastingSchema.safeParse(tasting);
    if (!parsed.success) {
      return { ok: false, part: "tasting", tastingSaved: false, error: parsed.error.issues[0]!.message };
    }
    result = await createTasting(user.id, parsed.data);
  } else {
    // The client's bottleId goes through the schema too: only absent, null or a positive whole number get as far as updateTasting.
    const parsed = tastingPatchSchema.safeParse({ ...tasting, bottleId: input.bottleId });
    if (!parsed.success) {
      return { ok: false, part: "tasting", tastingSaved: false, error: parsed.error.issues[0]!.message };
    }
    // Editing can change the bottle; updateTasting checks it is the owner's bottle of this label.
    result = await updateTasting(user.id, input.editId, parsed.data);
  }
  if (!result.ok) return { ok: false, part: "tasting", tastingSaved: false, error: result.message };

  let note = "Saved.";
  let bottleError: string | null = null;
  const bottleId = result.bottleId; // the tasting's own bottle, never the client's claim
  if (input.bottle && bottleId !== null) {
    try {
      const patch = bottlePatch(input.bottle);
      if (patch) {
        const updated = await updateBottle(bottleId, user.id, patch);
        if (!updated || !updated.ok) {
          bottleError = updated?.message ?? "that bottle is gone.";
        } else if (patch.ifOpenedCleared === "seal") {
          note += " Marked sealed.";
        } else {
          if (patch.fillPct !== undefined) note += ` Fill level: ${fillWords(patch.fillPct, false)}`;
          if (patch.dateOpened !== undefined) note += ` Opened: ${patch.dateOpened ?? "date unknown"}`;
        }
      }
    } catch (error) {
      // A thrown error may carry database internals, so it is never shown.
      console.error("savePourAction: bottle step failed", safeSummary(error));
      bottleError = "that bottle could not be updated.";
    }
    if (bottleError === null && input.bottle.markFinished === true) {
      try {
        const killed = await killBottleAction(bottleId);
        if (killed.ok) note += `${note.endsWith(".") ? " " : ". "}Marked finished.`;
        else bottleError = killed.error;
      } catch (error) {
        console.error("savePourAction: marking finished failed", safeSummary(error));
        bottleError = "that bottle could not be updated.";
      }
    }
  }

  // The tasting is persisted even when the bottle step fails, so refresh its readers too.
  revalidatePath("/journal");
  revalidatePath("/bottles");
  revalidatePath(`/expressions/${input.labelId}`);
  if (bottleId !== null) revalidatePath(`/bottles/${bottleId}`);
  if (bottleError !== null) {
    return {
      ok: false, part: "bottle", tastingSaved: true, savedId: result.id,
      error: "Your pour was saved, but the bottle could not be updated: " + bottleError,
    };
  }
  return { ok: true, id: result.id, note };
}

/** Deletes one of the signed-in account's tastings; someone else's, or a missing one, is simply gone. */
export async function deleteTastingAction(id: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireSession();
  const deleted = Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? await deleteTastingReturning(user.id, id) : null;
  if (!deleted) return { ok: false, error: "That tasting is gone." };
  revalidatePath("/journal");
  revalidatePath("/bottles");
  revalidatePath(`/expressions/${deleted.labelId}`);
  if (deleted.bottleId !== null) revalidatePath(`/bottles/${deleted.bottleId}`);
  return { ok: true };
}
