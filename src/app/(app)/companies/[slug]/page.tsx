import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { EntityChip, EntityPage } from "@/components/entities/entity-page";
import { EditEntityButton } from "@/components/entities/edit-entity-button";
import { requireSession } from "@/lib/auth";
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
          {row.brands.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Brands</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {row.brands.map((brand) => (
                  <EntityChip key={brand.id} href={`/brands/${brand.slug}` as Route}>{brand.name}</EntityChip>
                ))}
              </div>
            </div>
          ) : null}
          {row.distilleries.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Distilleries</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {row.distilleries.map((distillery) => (
                  <EntityChip key={distillery.id} href={`/distilleries/${distillery.slug}` as Route}>{distillery.name}</EntityChip>
                ))}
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
      preset={{ companyIds: [row.id] }}
      searchParams={query}
      emptyMessage="Nothing on the shelf from this company yet."
    />
  );
}
