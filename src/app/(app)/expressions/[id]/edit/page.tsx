import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogBottle } from "@/components/catalog/catalog-bottle";
import { REFERENCE_OPTION_LOADERS } from "@/lib/admin/registry";
import { requireSession } from "@/lib/auth";
import { bottleSuggestions } from "@/lib/bottles/suggestions-query";
import { loadCatalogLabel } from "@/lib/expressions/catalog";
import { existingLabelData } from "@/lib/expressions/existing-label-data";
import { expressionFormData } from "@/lib/expressions/form-data";
import { labelBottles, labelDateChoices } from "@/lib/expressions/queries";
import { releaseChoices } from "@/lib/releases-store";

export const metadata: Metadata = { title: "Edit Label" };
export const dynamic = "force-dynamic";

/** The label on the data sheet: open, with no bottle picked (its bottles are tabs), and a Save that writes the label alone. */
export default async function EditExpressionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireSession();
  const { id } = await params;
  const expressionId = Number(id);
  if (!Number.isInteger(expressionId)) notFound();

  const [{ options, categoryGroups, categoryKinds }, stores, label, bottles, existing] = await Promise.all([
    expressionFormData(expressionId, user.id),
    REFERENCE_OPTION_LOADERS.stores(user.id),
    loadCatalogLabel(expressionId, user.id),
    labelBottles(expressionId, user.id),
    existingLabelData(expressionId, user.id),
  ]);
  if (!label) notFound();
  const suggestions = await bottleSuggestions(user.id, stores.map((store) => store.label));

  return (
    <div className="flex flex-col gap-6">
      <CatalogBottle
        mode="edit"
        title="Edit label"
        labelOptions={options}
        bottleOptions={{ storeId: stores }}
        categoryGroups={categoryGroups}
        categoryKinds={categoryKinds}
        colaLookup={existing.colaLookup}
        initialLabel={label}
        editBottle={null}
        bottlesOfLabel={bottles}
        existing={existing}
        suggestions={suggestions}
        releases={await releaseChoices(user.id)}
        labelDates={await labelDateChoices(user.id)}
      />
    </div>
  );
}
