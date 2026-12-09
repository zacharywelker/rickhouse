import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EntityPage } from "@/components/entities/entity-page";
import { EditEntityButton } from "@/components/entities/edit-entity-button";
import { EntityPlaceMap } from "@/components/map/entity-place-map";
import { requireSession } from "@/lib/auth";
import { COUNT_FILTER_KEY } from "@/lib/entities/counts";
import { getCooperage } from "@/lib/entities/queries";
import { formatPlace } from "@/lib/places";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const [{ slug }, user] = await Promise.all([params, requireSession()]);
  const row = await getCooperage(slug, user.id);
  return { title: row?.name ?? "Cooperage" };
}

export default async function CooperagePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query, user] = await Promise.all([params, searchParams, requireSession()]);
  const row = await getCooperage(slug, user.id);
  if (!row) notFound();

  return (
    <EntityPage
      actions={<EditEntityButton resource="cooperages" id={row.id} />}
      kind="Cooperage"
      name={row.name}
      meta={[{ label: "Location", value: formatPlace(row) ?? "—" }]}
      extra={<div className="mt-4"><EntityPlaceMap resource="cooperages" id={row.id} /></div>}
      notes={row.notes}
      preset={{ [COUNT_FILTER_KEY.cooperages]: [row.id] }}
      searchParams={query}
      emptyMessage="No bottles are matured in this cooperage's casks yet."
    />
  );
}
