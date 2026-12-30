import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { readAssignment } from "@/lib/mashbill-styles/catalog";
import {
  brands,
  companies,
  cooperages,
  distilleries,
  expressionMashbills,
  finishes,
  ingredients,
  mashbillGrains,
  mashbills,
  stores,
} from "@/db/schema";
import { mashbillTitle } from "@/lib/mashbills";
import { describeRecipe } from "@/lib/expressions/queries";

/**
 * Lookups for the entity pages. Each one resolves the record itself; the
 * bottles beneath it come from the same grid query the collection uses, with
 * a preset filter, so entity pages inherit sorting and paging for free.
 */

export async function getDistillery(slug: string, ownerId: number) {
  const [row] = await db
    .select({
      id: distilleries.id,
      name: distilleries.name,
      slug: distilleries.slug,
      city: distilleries.city,
      state: distilleries.state,
      country: distilleries.country,
      dspNumber: distilleries.dspNumber,
      founded: distilleries.founded,
      disclosure: distilleries.disclosure,
      notes: distilleries.notes,
      company: companies.name,
    })
    .from(distilleries)
    .leftJoin(companies, eq(distilleries.companyId, companies.id))
    .where(and(eq(distilleries.ownerId, ownerId), eq(distilleries.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function getBrand(slug: string, ownerId: number) {
  const [row] = await db
    .select({
      id: brands.id,
      name: brands.name,
      slug: brands.slug,
      isNdp: brands.isNdp,
      notes: brands.notes,
      company: companies.name,
      companyCity: companies.city,
      companyState: companies.state,
      companyCountry: companies.country,
    })
    .from(brands)
    .leftJoin(companies, eq(brands.companyId, companies.id))
    .where(and(eq(brands.ownerId, ownerId), eq(brands.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function getCompany(slug: string, ownerId: number) {
  const parent = alias(companies, "parent");
  const [row] = await db
    .select({
      id: companies.id,
      name: companies.name,
      slug: companies.slug,
      parent: parent.name,
      city: companies.city,
      state: companies.state,
      country: companies.country,
      website: companies.website,
      notes: companies.notes,
    })
    .from(companies)
    .leftJoin(parent, and(eq(companies.parentId, parent.id), eq(parent.ownerId, ownerId)))
    .where(and(eq(companies.ownerId, ownerId), eq(companies.slug, slug)))
    .limit(1);
  if (!row) return null;

  const [companyBrands, companyDistilleries] = await Promise.all([
    db
      .select({ id: brands.id, name: brands.name, slug: brands.slug })
      .from(brands)
      .where(and(eq(brands.ownerId, ownerId), eq(brands.companyId, row.id)))
      .orderBy(asc(brands.name)),
    db
      .select({ id: distilleries.id, name: distilleries.name, slug: distilleries.slug })
      .from(distilleries)
      .where(and(eq(distilleries.ownerId, ownerId), eq(distilleries.companyId, row.id)))
      .orderBy(asc(distilleries.name)),
  ]);
  return { ...row, brands: companyBrands, distilleries: companyDistilleries };
}

export async function getCooperage(slug: string, ownerId: number) {
  const [row] = await db
    .select({ id: cooperages.id, name: cooperages.name, slug: cooperages.slug, city: cooperages.city, state: cooperages.state, country: cooperages.country, notes: cooperages.notes })
    .from(cooperages)
    .where(and(eq(cooperages.ownerId, ownerId), eq(cooperages.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function getFinish(slug: string, ownerId: number) {
  const [row] = await db
    .select()
    .from(finishes)
    .where(and(eq(finishes.ownerId, ownerId), eq(finishes.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function getIngredient(id: number, ownerId: number) {
  const [row] = await db
    .select({ id: ingredients.id, name: ingredients.name, kind: ingredients.kind, family: ingredients.family })
    .from(ingredients)
    .where(and(eq(ingredients.id, id), eq(ingredients.ownerId, ownerId)))
    .limit(1);
  return row ?? null;
}

/**
 * The same name under other kinds (Wheat is a gin base and a vodka base), so a click on one can reach
 * the other. Scoped by owner twice: the rows themselves and the bottles counted under them.
 */
export async function getAlsoUsedAs(row: { id: number; name: string }, ownerId: number) {
  return db
    .select({
      id: ingredients.id,
      kind: ingredients.kind,
      // Qualified by hand: Drizzle renders a bare "id" here, which would bind to bottles.id inside the subquery.
      bottles: sql<number>`(select count(distinct b.id)::int from bottles b join expression_ingredients ei on ei.expression_id = b.expression_id where ei.ingredient_id = "ingredients"."id" and b.owner_id = ${ownerId})`,
    })
    .from(ingredients)
    .where(and(eq(ingredients.ownerId, ownerId), eq(ingredients.name, row.name), ne(ingredients.id, row.id)))
    .orderBy(asc(ingredients.kind));
}

export async function getStore(slug: string, ownerId: number) {
  const [row] = await db
    .select()
    .from(stores)
    .where(and(eq(stores.ownerId, ownerId), eq(stores.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function getMashbill(id: number, ownerId: number) {
  const [row] = await db
    .select({
      id: mashbills.id,
      name: mashbills.name,
      isSecret: mashbills.isSecret,
      isGeneric: mashbills.isGeneric,
      styleFamily: mashbills.styleFamily,
      styleLevel: mashbills.styleLevel,
      recipe: sql<string | null>`(
        select string_agg(g.grain || ':' || g.percent, '|' order by g.position)
          from ${mashbillGrains} g where g.mashbill_id = ${mashbills}.id
      )`,
      notes: mashbills.notes,
    })
    .from(mashbills)
    .where(and(eq(mashbills.id, id), eq(mashbills.ownerId, ownerId)))
    .limit(1);
  if (!row) return null;
  const recipe = describeRecipe(row.recipe);
  const { styleFamily, styleLevel, ...rest } = row;
  return { ...rest, recipe, title: mashbillTitle(row, recipe), assigned: readAssignment(styleFamily, styleLevel) };
}

/** Every grain split this mashbill is used in; check ownership with getMashbill first. */
export async function mashbillUse(id: number): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(expressionMashbills)
    .where(eq(expressionMashbills.mashbillId, id));
  return row?.count ?? 0;
}

export async function allDistilleries(ownerId: number) {
  return db
    .select({
      id: distilleries.id,
      name: distilleries.name,
      slug: distilleries.slug,
      state: distilleries.state,
      country: distilleries.country,
    })
    .from(distilleries)
    .where(eq(distilleries.ownerId, ownerId))
    .orderBy(asc(distilleries.name));
}
