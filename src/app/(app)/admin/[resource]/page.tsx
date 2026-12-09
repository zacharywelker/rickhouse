import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ResourceView } from "@/components/admin/resource-view";
import { PlaceMapSection } from "@/components/map/place-map-section";
import { entityHref } from "@/lib/admin/entity-href";
import { RESOURCES, isResourceKey } from "@/lib/admin/registry";
import { parseAdminSort } from "@/lib/admin/sort";
import { requireSession } from "@/lib/auth";
import { isPinnable } from "@/lib/map/pinnable";
import type { ColumnSpec } from "@/lib/admin/types";
import { entityBottleCounts, isCountedResource } from "@/lib/entities/counts";

/** Appended to every list that has entity pages: the same figure the page shows (see `entityBottleCounts`). */
const BOTTLES_COLUMN: ColumnSpec = { key: "bottles", label: "Bottles", numeric: true };

/**
 * One route for every lookup entity; the registry supplies the rest.
 *
 * Deliberately no `generateStaticParams`: it would prerender these at build
 * time, and the image is built in CI with no database to read from.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ resource: string }>;
}): Promise<Metadata> {
  const { resource } = await params;
  return { title: isResourceKey(resource) ? RESOURCES[resource].label : "Not found" };
}

export default async function ResourcePage({
  params,
  searchParams,
}: {
  params: Promise<{ resource: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ resource }, query] = await Promise.all([params, searchParams]);
  if (!isResourceKey(resource)) notFound();

  const user = await requireSession();
  const config = RESOURCES[resource];
  const [listed, options] = await Promise.all([config.list(user.id), config.optionsFor(user.id)]);
  const counts = isCountedResource(config.key) ? await entityBottleCounts(config.key, listed.map((row) => row.id), user.id) : null;
  const columns = counts ? [...config.columns, BOTTLES_COLUMN] : config.columns;
  const rows = listed.map((row) => {
    const href = entityHref(config.key, row);
    return { ...row, ...(href ? { href } : {}), cells: counts ? { ...row.cells, bottles: counts.get(row.id) ?? 0 } : row.cells };
  });

  return (
    <ResourceView
      resourceKey={config.key}
      label={config.label}
      singular={config.singular}
      fields={config.fields}
      columns={columns}
      rows={rows}
      sort={parseAdminSort(query, columns)}
      options={options}
      readOnly={resource === "categories" && user.role !== "admin"}
      before={isPinnable(resource) ? <PlaceMapSection resource={resource} /> : null}
    />
  );
}
