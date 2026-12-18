import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogBottle } from "@/components/catalog/catalog-bottle";
import { REFERENCE_OPTION_LOADERS } from "@/lib/admin/registry";
import { requireSession } from "@/lib/auth";
import { bottleSuggestions } from "@/lib/bottles/suggestions-query";
import { bottlePhotosFor } from "@/lib/bottles/photo-layout-store";
import { existingLabelData } from "@/lib/expressions/existing-label-data";
import { loadCatalogLabel } from "@/lib/expressions/catalog";
import { expressionFormData } from "@/lib/expressions/form-data";
import { getBottle, labelBottles, labelDateChoices } from "@/lib/expressions/queries";
import { savedSlotPhotos, vintageCarry } from "@/lib/photos/photo-slot-model";
import { labelVersionChoices } from "@/lib/other-names-store";
import { releaseChoices } from "@/lib/releases-store";

export const metadata: Metadata = { title: "Edit bottle" };
export const dynamic = "force-dynamic";

/** The bottle on the data sheet: its label collapsed above it, its sibling bottles as tabs, one save. */
export default async function EditBottlePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireSession();
  const { id } = await params;
  const bottleId = Number(id);
  if (!Number.isInteger(bottleId)) notFound();

  const row = await getBottle(bottleId, user.id);
  if (!row) notFound();

  const [{ options, categoryGroups, categoryKinds }, stores, label, photos, siblings, existing] = await Promise.all([
    expressionFormData(null, user.id),
    REFERENCE_OPTION_LOADERS.stores(user.id),
    loadCatalogLabel(row.expression.id, user.id),
    bottlePhotosFor(bottleId, user.id),
    labelBottles(row.expression.id, user.id),
    existingLabelData(row.expression.id, user.id),
  ]);
  if (!label || !photos) notFound();
  const suggestions = await bottleSuggestions(user.id, stores.map((store) => store.label));
  const bottle = row.bottle;

  return (
    <div className="flex flex-col gap-6">
      <CatalogBottle
        mode="edit"
        title="Edit bottle"
        labelOptions={options}
        bottleOptions={{ storeId: stores }}
        categoryGroups={categoryGroups}
        categoryKinds={categoryKinds}
        colaLookup={existing.colaLookup}
        initialLabel={label}
        editBottle={{
          id: bottleId,
          values: bottle as unknown as Record<string, string | number | boolean | null>,
          life: { isOpen: bottle.isOpen, fillPct: bottle.fillPct, dateOpened: bottle.dateOpened ?? "" },
          photos: savedSlotPhotos(photos.shown, photos.hidden),
          vintage: vintageCarry(photos.shown, photos.hidden),
          savedLayout: photos.savedLayout,
        }}
        bottlesOfLabel={siblings}
        existing={existing}
        suggestions={suggestions}
        releases={await releaseChoices(user.id)}
        labelVersions={await labelVersionChoices(user.id)}
        labelDates={await labelDateChoices(user.id)}
      />
    </div>
  );
}
