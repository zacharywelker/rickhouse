import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { EntityChip, EntityPage } from "@/components/entities/entity-page";
import { EditEntityButton } from "@/components/entities/edit-entity-button";
import { EntityPlaceMap } from "@/components/map/entity-place-map";
import { entityHref } from "@/lib/admin/entity-href";
import { requireSession } from "@/lib/auth";
import { COUNT_FILTER_KEY } from "@/lib/entities/counts";
import { getCompany } from "@/lib/entities/queries";
import { formatPlace } from "@/lib/places";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const [{ slug }, user] = await Promise.all([params, requireSession()]);
  const row = await getCompany(slug, user.id);
  return { title: row?.name ?? "Company" };
}

export default async function CompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query, user] = await Promise.all([params, searchParams, requireSession()]);
  const row = await getCompany(slug, user.id);
  if (!row) notFound();

  return (
    <EntityPage
      actions={<EditEntityButton resource="companies" id={row.id} />}
      kind="Company"
      name={row.name}
      badges={
        <>
          {row.parent ? <Badge>{row.parent}</Badge> : null}
          {row.website ? <Badge>{row.website}</Badge> : null}
        </>
      }
      extra={
        <>
          <div className="mt-4"><EntityPlaceMap resource="companies" id={row.id} /></div>
          {row.brands.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Brands</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {row.brands.map((brand) => {
                  const href = entityHref("brands", { id: brand.id, values: { slug: brand.slug } });
                  return href ? <EntityChip key={brand.id} href={href as Route}>{brand.name}</EntityChip> : <Badge key={brand.id}>{brand.name}</Badge>;
                })}
              </div>
            </div>
          ) : null}
          {row.distilleries.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Distilleries</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {row.distilleries.map((distillery) => {
                  const href = entityHref("distilleries", { id: distillery.id, values: { slug: distillery.slug } });
                  return href ? <EntityChip key={distillery.id} href={href as Route}>{distillery.name}</EntityChip> : <Badge key={distillery.id}>{distillery.name}</Badge>;
                })}
              </div>
            </div>
          ) : null}
        </>
      }
      meta={[
        { label: "Location", value: formatPlace(row) ?? "—" },
        { label: "Website", value: row.website || "—" },
        { label: "Parent", value: row.parent || "—" },
      ]}
      notes={row.notes}
      preset={{ [COUNT_FILTER_KEY.companies]: [row.id] }}
      searchParams={query}
      emptyMessage="Nothing on the shelf from this company yet."
    />
  );
}
