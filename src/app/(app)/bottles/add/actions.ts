"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottles, expressionReleases, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { bottleSchema, bottleStateSchema, expressionSchema } from "@/lib/expressions/schema";
import { bottleLifecycleDateError, settleEditedBottleOpen, settleNewBottleOpen } from "@/lib/bottles/opened-rules";
import { dropStaleLayout, movesHistory } from "@/lib/bottles/relabel";
import { ownedBottle } from "@/lib/bottles/state";
import { searchLabels, type CategoryFacet, type HitGroup, type TypedCode } from "@/lib/expressions/label-search";
import { loadLabelDocs } from "@/lib/expressions/label-search-docs";
import { loadCatalogLabel, type CatalogLabel } from "@/lib/expressions/catalog";
import { LabelRejected, NotOwned, attachPendingColas, fieldErrorsOf, labelValues, linksFrom, writeLabel } from "@/lib/expressions/save";
import { settleLabelChoices } from "@/lib/expressions/label-choices";
import { pendingTtbIds } from "@/lib/cola/ids";
import type { FieldValue } from "@/lib/forms/values";
import { bottleSpiritForExpression, categoryFieldGroups, categoryKindsById, labelBottles } from "@/lib/expressions/queries";
import type { TabBottle } from "@/lib/bottles/tab-title";
import { parseReleaseRows } from "@/lib/releases";
import { deleteStoredPhotos, syncExpressionReleases, type StoredPhoto } from "@/lib/releases-store";
import { parseOtherNames } from "@/lib/other-names";
import { syncExpressionNames } from "@/lib/other-names-store";
import { withBottleSpiritFacts } from "@/lib/expressions/spirit-details";

export type CatalogHit = {
  id: number;
  brand: string;
  name: string;
  category: string;
  proof: string | null;
  bottles: number;
  distilleries: string[];
  group: HitGroup;
  via: string | null;
  exact: boolean;
};

export type CatalogSearch = { hits: CatalogHit[]; facets: CategoryFacet[]; total: number; code: TypedCode };

/** The search box on the search-first Add bottle page. */
export async function searchCatalogLabelsAction(query: string, categoryId: number | null): Promise<CatalogSearch> {
  const user = await requireSession();
  const result = searchLabels(await loadLabelDocs(user.id), String(query).slice(0, 200), {
    categoryId: Number.isInteger(categoryId) ? categoryId : null,
    limit: 25,
  });
  return {
    ...result,
    hits: result.hits.map((hit) => ({
      id: hit.doc.id,
      brand: hit.doc.brand,
      name: hit.doc.name,
      category: hit.doc.category,
      proof: hit.doc.proof,
      bottles: hit.doc.bottles,
      distilleries: hit.doc.distilleries,
      group: hit.group,
      via: hit.via,
      exact: hit.exact,
    })),
  };
}

/** A chosen label: what the page shows of it, and what it needs to edit it in place. */
export async function catalogLabelAction(id: number): Promise<CatalogLabel | null> {
  const user = await requireSession();
  if (!Number.isInteger(id)) return null;
  return loadCatalogLabel(id, user.id);
}

/** The label a bottle is being moved to: what the page shows of it, and its bottles for the tab strip (the account's own, both). */
export async function moveTargetAction(id: number): Promise<{ label: CatalogLabel; bottles: TabBottle[] } | null> {
  const user = await requireSession();
  if (!Number.isInteger(id)) return null;
  const label = await loadCatalogLabel(id, user.id);
  return label ? { label, bottles: await labelBottles(id, user.id) } : null;
}

export type CatalogInput = {
  /** The label chosen from the search, or null for a new one. */
  expressionId: number | null;
  /** The label's fields: a new label's, or a chosen label's when edited in place. Null leaves a chosen label as it is. */
  label: Record<string, FieldValue> | null;
  /** The label's lists, as the pickers submit them (JSON). */
  links: { distilleryLinks: string; mashbillLinks: string; finishLinks: string; ingredientLinks?: string } | null;
  /** TTB approvals picked for a new label. */
  ttbIds: string;
  /** A new label's vintages, as the label form submits them (JSON rows). */
  vintages?: string;
  /** Which of those vintages the bottle is, by name; blank for none. */
  vintageName?: string;
  /** Set to edit that bottle (it must be the signed-in owner's); `expressionId` differing from its current label moves it. */
  bottleId?: number | null;
  /** An existing label's other names, one per line, as the label form submits them. Left alone when absent. */
  otherNames?: string;
  /** An existing label's vintages (JSON rows), as the label form submits them. Left alone when absent. */
  releases?: string;
  /** The bottle's values; null saves the label alone. */
  bottle: Record<string, FieldValue> | null;
};

export type CatalogResult =
  | { ok: true; bottleId: number | null; expressionId: number; message: string }
  | { ok: false; error: string; labelErrors: Record<string, string>; bottleErrors: Record<string, string> };

/**
 * The label (new, edited, or as it was) and its bottle, in one transaction:
 * a new label is never left behind without the bottle it was made for, and a
 * bottle is never saved against a label edit that failed. Photos follow, once
 * the bottle exists, through the same upload route as the bottle page.
 */
export async function catalogBottleAction(input: CatalogInput): Promise<CatalogResult> {
  const user = await requireSession();

  const chosenId = Number.isInteger(input.expressionId) && (input.expressionId ?? 0) > 0 ? input.expressionId : null;
  const editId = Number.isInteger(input.bottleId) && (input.bottleId ?? 0) > 0 ? input.bottleId! : null;
  // An edited bottle always has a label already.
  if (editId !== null && chosenId === null) {
    return { ok: false, error: "Choose a label.", labelErrors: {}, bottleErrors: {} };
  }
  if (chosenId === null && !input.label) {
    return { ok: false, error: "Choose a label, or start a new one.", labelErrors: {}, bottleErrors: {} };
  }

  const label = input.label ? expressionSchema.safeParse(input.label) : null;
  // The label's id is not known yet for a new one; any positive id passes the
  // check, and the real one is set below.
  const bottle = input.bottle ? bottleSchema.safeParse({ ...input.bottle, expressionId: chosenId ?? 1 }) : null;
  // Opened, level and the date opened ride in the bottle's values; bottleSchema drops them.
  const state = input.bottle ? bottleStateSchema.safeParse(input.bottle) : null;

  const labelErrors = label && !label.success ? fieldErrorsOf(label.error.issues) : {};
  const bottleErrors = {
    ...(!bottle || bottle.success ? {} : fieldErrorsOf(bottle.error.issues)),
    ...(!state || state.success ? {} : fieldErrorsOf(state.error.issues)),
  };
  if ((label && !label.success) || (bottle && !bottle.success) || (state && !state.success)) {
    // A normal return value, so nothing else records which field failed.
    console.warn("[rickhouse] add bottle rejected", { labelErrors, bottleErrors });
    const first = label && !label.success ? "the label" : "the bottle";
    return { ok: false, error: `Check the highlighted fields on ${first}.`, labelErrors, bottleErrors };
  }

  const bottleIn = bottle?.success ? bottle.data : null;
  const stateIn = state?.success ? state.data : null;

  // A release can only be one of a chosen label's; a new label has none yet.
  const bottleData = bottleIn
    ? await (async () => {
        const spirit = chosenId === null
          ? { kind: (await categoryKindsById())[label?.success ? label.data.categoryId : -1] ?? "other", ginAged: label?.success ? label.data.isAgedGin : false, group: (await categoryFieldGroups())[label?.success ? label.data.categoryId : -1] ?? "other" }
          : await bottleSpiritForExpression(chosenId);
        return withBottleSpiritFacts(
          chosenId === null ? { ...bottleIn, releaseId: null, expressionNameId: null } : await settleLabelChoices(editId === null ? { ...bottleIn } : keepRetired(bottleIn, input.bottle!)),
          spirit.kind,
          spirit.ginAged,
          spirit.group,
        );
      })()
    : null;

  // A new label's vintages are written with it, so the bottle can be one of them. The form leaves the section out for
  // vodka, amaro and liqueur, and so does this. An existing label's come as `releases`, written as the label form does.
  const newLabelGroup = chosenId === null && label?.success ? (await categoryFieldGroups())[label.data.categoryId] : undefined;
  const parsedVintages =
    chosenId === null
      ? input.vintages && !["vodka", "amaro", "liqueur"].includes(newLabelGroup ?? "") ? parseReleaseRows(input.vintages) : null
      : input.releases !== undefined ? parseReleaseRows(input.releases) : null;
  if (parsedVintages?.error) {
    return { ok: false, error: parsedVintages.error, labelErrors: { releases: parsedVintages.error }, bottleErrors: {} };
  }
  const otherNames = input.otherNames !== undefined ? parseOtherNames(input.otherNames) : null;
  if (otherNames?.error) {
    return { ok: false, error: otherNames.error, labelErrors: { otherNames: otherNames.error }, bottleErrors: {} };
  }

  const links = linksFrom(input.links ?? {});
  // Which write a database error came from, so it lands on the right half of the page.
  const progress: { stage: "label" | "bottle" } = { stage: "label" };
  let removedPhotos: StoredPhoto[] = [];
  try {
    const values = label?.success ? await labelValues(label.data, user.id, chosenId) : null;

    const { expressionId, bottleId } = await db.transaction(async (tx) => {
      // Before anything is written: another account's bottle id is refused outright.
      const stored = editId === null ? null : (await tx.select().from(bottles).where(ownedBottle(editId, user.id)).limit(1))[0];
      if (editId !== null && !stored) throw new BottleGone();

      let expressionId: number;
      if (values) {
        expressionId = await writeLabel(tx, user.id, chosenId, values, links);
      } else {
        const [owned] = await tx
          .select({ id: expressions.id })
          .from(expressions)
          .where(and(eq(expressions.id, chosenId!), eq(expressions.ownerId, user.id)))
          .limit(1);
        if (!owned) throw new NotOwned();
        expressionId = owned.id;
      }
      if (otherNames) await syncExpressionNames(tx, expressionId, otherNames.names);
      // The label's vintages, then the one this bottle is (by the name it was typed with).
      let vintageId: number | null = null;
      if (parsedVintages && (chosenId !== null || parsedVintages.releases.length > 0)) {
        removedPhotos = await syncExpressionReleases(tx, expressionId, parsedVintages.releases);
        const wanted = (input.vintageName ?? "").trim();
        if (wanted !== "") {
          const [found] = await tx
            .select({ id: expressionReleases.id })
            .from(expressionReleases)
            .where(and(eq(expressionReleases.expressionId, expressionId), eq(expressionReleases.name, wanted)))
            .limit(1);
          vintageId = found?.id ?? null;
        }
      }
      if (!bottleData || !stateIn) return { expressionId, bottleId: null };
      // The syncs above may have removed the vintage or older name the bottle points at: settle against what is left.
      if (chosenId !== null) await settleLabelChoices(bottleData, tx);

      progress.stage = "bottle";
      // A chosen vintage supplies the batch and year, so the bottle keeps neither of its own.
      const vintage = vintageId !== null ? { releaseId: vintageId, batch: null, releaseYear: null } : {};
      const open = { ...bottleData, isOpen: stateIn.isOpen, fillPct: stateIn.fillPct, dateOpened: stateIn.dateOpened };
      const day = new Date().toISOString().slice(0, 10);

      if (!stored) {
        const [row] = await tx
          .insert(bottles)
          .values({ ...settleNewBottleOpen(open, day), ...vintage, expressionId, ownerId: user.id })
          .returning({ id: bottles.id });
        return { expressionId, bottleId: row!.id };
      }
      // The open rules read the stored state; a bottle that is sold, killed, sampled, traded or wished for keeps what was typed, except that a blank Opened on keeps the stored date.
      const settled = stored.status === "owned" || stored.status === "open" ? settleEditedBottleOpen(stored, open, day) : { ...open, dateOpened: open.dateOpened ?? stored.dateOpened };
      // The sheet does not submit the killed date, so the stored one is checked against the date opened that is about to be saved.
      // Only a typed change is checked: a bottle whose stored dates already disagree still saves its other edits.
      const dates = (settled.dateOpened ?? null) !== (stored.dateOpened ?? null)
        ? bottleLifecycleDateError({ dateOpened: settled.dateOpened ?? null, dateKilled: stored.dateKilled ?? null }, day)
        : null;
      if (dates) throw new DateRejected(dates.message);
      // A moved bottle takes its tastings and tournament entries with it, in the same statement (composite keys).
      const updated = await tx
        .with(...movesHistory(user.id, [stored.id], expressionId))
        .update(bottles)
        .set({ ...settled, ...vintage, expressionId })
        .where(ownedBottle(stored.id, user.id))
        .returning({ id: bottles.id });
      if (updated.length === 0) throw new BottleGone();
      await dropStaleLayout(tx, stored.id);
      return { expressionId, bottleId: stored.id };
    });

    // Files only once the rows are gone for good.
    await deleteStoredPhotos(removedPhotos);

    const approvals =
      chosenId === null ? await attachPendingColas(expressionId, user.id, pendingTtbIds(input.ttbIds)) : "";

    revalidatePath("/bottles");
    if (bottleId !== null) revalidatePath(`/bottles/${bottleId}`);
    revalidatePath("/expressions");
    revalidatePath(`/expressions/${expressionId}`);
    revalidatePath("/");
    const message =
      editId !== null ? "Bottle saved."
        : bottleId === null ? (chosenId === null ? "Label added." : "Label saved.")
        : `${chosenId === null ? "Label and bottle added." : "Bottle added."}${approvals}`;
    return { ok: true, bottleId, expressionId, message: bottleId === null ? `${message}${approvals}` : message };
  } catch (error: unknown) {
    if (error instanceof BottleGone) {
      return { ok: false, error: "That bottle is gone.", labelErrors: {}, bottleErrors: {} };
    }
    if (error instanceof DateRejected) {
      return { ok: false, error: error.message, labelErrors: {}, bottleErrors: { dateOpened: error.message } };
    }
    if (error instanceof NotOwned) {
      return { ok: false, error: "That label is gone. Search for it again.", labelErrors: {}, bottleErrors: {} };
    }
    if (error instanceof LabelRejected) {
      return { ok: false, error: error.message, labelErrors: { ingredientLinks: error.message }, bottleErrors: {} };
    }
    const { stage } = progress;
    const shaped = mapDbError(error, { singular: stage === "label" ? "Label" : "Bottle" });
    const fieldErrors = shaped.ok ? {} : (shaped.fieldErrors ?? {});
    return {
      ok: false,
      error: shaped.ok ? "Could not save." : shaped.error,
      labelErrors: stage === "label" ? fieldErrors : {},
      bottleErrors: stage === "bottle" ? fieldErrors : {},
    };
  }
}

/**
 * Fields the sheet no longer posts: an edit that does not carry them leaves the stored values (and the age statement a
 * brandy grade sets) alone, as saveBottleAction does.
 */
const RETIRED_BOTTLE_FIELDS = ["bottleCount", "brandyGrade"] as const;
function keepRetired<T extends Record<string, unknown>>(parsed: T, posted: Record<string, unknown>): T {
  const out = { ...parsed };
  for (const key of RETIRED_BOTTLE_FIELDS) if (!(key in posted)) delete out[key];
  return out;
}

/** The dates the bottle would end up with contradict each other (the message is the one the other date paths give). */
class DateRejected extends Error {}

/** The bottle id is not the signed-in account's (or is gone): the same answer either way. */
class BottleGone extends Error {}
