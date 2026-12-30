import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EntityPage } from "@/components/entities/entity-page";
import { EditEntityButton } from "@/components/entities/edit-entity-button";
import { requireSession } from "@/lib/auth";
import { COUNT_FILTER_KEY } from "@/lib/entities/counts";
import { getMashbill } from "@/lib/entities/queries";
import { assignmentLabel } from "@/lib/mashbill-styles/catalog";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const [{ id }, user] = await Promise.all([params, requireSession()]);
  const row = Number.isInteger(Number(id)) ? await getMashbill(Number(id), user.id) : null;
  return { title: row ? row.title : "Mashbill" };
}

export default async function MashbillPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireSession()]);
  const mashbillId = Number(id);
  if (!Number.isInteger(mashbillId)) notFound();

  const row = await getMashbill(mashbillId, user.id);
  if (!row) notFound();

  return (
    <EntityPage
      actions={<EditEntityButton resource="mashbills" id={mashbillId} />}
      kind="Mashbill"
      name={row.title}
      meta={[{ label: "Recipe", value: row.isGeneric ? "Generic" : row.recipe }, { label: "Style", value: assignmentLabel(row.assigned) }]}
      notes={row.notes}
      preset={{ [COUNT_FILTER_KEY.mashbills]: [mashbillId] }}
      searchParams={query}
      emptyMessage="Nothing on the shelf uses this recipe yet."
    />
  );
}
