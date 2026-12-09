import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { EntityPage } from "@/components/entities/entity-page";
import { EditEntityButton } from "@/components/entities/edit-entity-button";
import { EntityPlaceMap } from "@/components/map/entity-place-map";
import { requireSession } from "@/lib/auth";
import { COUNT_FILTER_KEY } from "@/lib/entities/counts";
import { getDistillery } from "@/lib/entities/queries";
import { nameWithYears } from "@/lib/other-names";
import { distilleryOtherNames } from "@/lib/other-names-store";
import { formatPlace } from "@/lib/places";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const [{ slug }, user] = await Promise.all([params, requireSession()]);
  const row = await getDistillery(slug, user.id);
  return { title: row?.name ?? "Distillery" };
}

export default async function DistilleryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query, user] = await Promise.all([params, searchParams, requireSession()]);
  const row = await getDistillery(slug, user.id);
  if (!row) notFound();
  const otherNames = await distilleryOtherNames(row.id);

  return (
    <EntityPage
      actions={<EditEntityButton resource="distilleries" id={row.id} />}
      kind="Distillery"
      name={row.name}
      badges={
        <>
          {row.disclosure === "undisclosed" ? <Badge>Undisclosed</Badge> : null}
          {row.company ? <Badge>{row.company}</Badge> : null}
        </>
      }
      meta={[
        { label: "Location", value: formatPlace(row) ?? "—" },
        { label: "DSP", value: row.dspNumber ?? "—" },
        { label: "Founded", value: row.founded ?? "—" },
        { label: "Owner", value: row.company ?? "—" },
      ]}
      alsoKnownAs={otherNames.map(nameWithYears)}
      extra={<div className="mt-4"><EntityPlaceMap resource="distilleries" id={row.id} /></div>}
      notes={row.notes}
      preset={{ [COUNT_FILTER_KEY.distilleries]: [row.id] }}
      searchParams={query}
      emptyMessage={
        row.disclosure === "undisclosed"
          ? "No bottles here yet. This stands in for labels that name only a place; the real distillery is not on them."
          : "No bottles in your collection were made here yet. Blends count — a bottle appears here if this distillery contributed any part of it."
      }
    />
  );
}
