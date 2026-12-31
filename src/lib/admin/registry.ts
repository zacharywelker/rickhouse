import "server-only";
import { and, asc, eq, ne, not, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { db } from "@/db";
import { describeMashbill, mashbillTitle, orderGrains, recipeKey } from "@/lib/mashbills";
import { assignmentLabel, choiceOf, readAssignment, type Assignment } from "@/lib/mashbill-styles/catalog";
import { styleColumns } from "@/lib/mashbill-styles/rule";
import {
  FIELD_GROUPS,
  FINISH_TYPES,
  INGREDIENT_KINDS,
  SCOTCH_REGIONS,
  type DistilleryDisclosure,
  brands,
  bottleTags,
  bottles,
  categories,
  companies,
  cooperages,
  distilleries,
  distilleryNames,
  expressionDistilleries,
  expressionFinishes,
  expressionIngredients,
  expressionMashbills,
  expressions,
  finishes,
  ingredients,
  mashbillGrains,
  mashbills,
  stores,
  tags,
} from "@/db/schema";
import { currentLocation } from "@/lib/map/current-place";
import { pinFor, placeChange, type PinRequest } from "@/lib/map/place-change";
import { sameImportPlace } from "@/lib/map-link/merge";
import type { VerifiedImportPreview } from "@/lib/map-link/preview-token";
import { HOME_COUNTRY, formatPlace, isScotchCountry, normalizeCountry, normalizeLocation, type Location } from "@/lib/places";
import { otherNamesText, parseOtherNames } from "@/lib/other-names";
import { syncDistilleryNames } from "@/lib/other-names-store";
import { resolveSlug } from "@/lib/slug";
import { createsCycle } from "./tree";
import { AdminRuleError } from "./errors";
import { FAMILIES, INGREDIENT_KIND_LABELS, lockFor, reservedNameError } from "@/lib/expressions/ingredient-rules";
import type { AdminRow, ColumnSpec, FieldSpec, Option } from "./types";
import {
  brandSchema,
  categorySchema,
  companySchema,
  distillerySchema,
  finishSchema,
  cooperageSchema,
  ingredientSchema,
  mashbillSchema,
  storeSchema,
  tagSchema,
} from "./schemas";

export const RESOURCE_KEYS = [
  "categories",
  "companies",
  "brands",
  "distilleries",
  "mashbills",
  "finishes",
  "cooperages",
  "ingredients",
  "stores",
  "tags",
] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];

export function isResourceKey(value: string): value is ResourceKey {
  return (RESOURCE_KEYS as readonly string[]).includes(value);
}

export type SaveOutcome =
  | { ok: true; id: number; /** The place to look up for a pin (the admin save action schedules it). */ pin?: PinRequest }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type ResourceConfig = {
  key: ResourceKey;
  label: string;
  singular: string;
  description: string;
  fields: FieldSpec[];
  columns: ColumnSpec[];
  /**
   * Every method takes the signed-in account: rows are listed, changed and
   * deleted only when they belong to it. Categories ignore it (shared).
   */
  list: (ownerId: number) => Promise<AdminRow[]>;
  /** Options for every `reference` field on this resource, keyed by field name. */
  optionsFor: (ownerId: number) => Promise<Record<string, Option[]>>;
  save: (raw: Record<string, unknown>, id: number | null, ownerId: number, imported?: VerifiedImportPreview) => Promise<SaveOutcome>;
  remove: (id: number, ownerId: number) => Promise<void>;
};

function importedCoordinates(imported: VerifiedImportPreview | undefined, place: Location, online = false) {
  if (!imported || online) return undefined;
  if (!sameImportPlace(imported.place, place)) {
    throw new AdminRuleError("The place changed. Import the link again or remove its pin.");
  }
  return { latitude: imported.pin.latitude, longitude: imported.pin.longitude };
}

// ------------------------------------------------------------
// Shared helpers
// ------------------------------------------------------------

function invalid(error: z.ZodError): SaveOutcome {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in fieldErrors)) fieldErrors[key] = issue.message;
  }
  const first = error.issues[0];
  return {
    ok: false,
    error: first ? first.message : "Please check the highlighted fields.",
    fieldErrors,
  };
}

const slugField: FieldSpec = {
  kind: "text",
  name: "slug",
  label: "URL Slug",
  placeholder: "generated from the name",
  help: "Used in links. Leave blank and one is made for you.",
  span: "half",
};

const notesField: FieldSpec = { kind: "textarea", name: "notes", label: "Notes" };

/**
 * City, state and country: the same three fields, in the same order, wherever a
 * location is asked for. Only a distillery has to have a country.
 */
function placeFields({ countryRequired = false }: { countryRequired?: boolean } = {}): FieldSpec[] {
  return [
    { kind: "text", name: "city", label: "City", placeholder: "Louisville", span: "half" },
    { kind: "text", name: "state", label: "State", placeholder: "KY or Kentucky", span: "half" },
    countryRequired
      ? { kind: "text", name: "country", label: "Country", required: true, defaultValue: HOME_COUNTRY, span: "half" }
      : { kind: "text", name: "country", label: "Country", placeholder: HOME_COUNTRY, span: "half" },
  ];
}

const nameColumn: ColumnSpec = { key: "name", label: "Name" };

// ------------------------------------------------------------
// Categories
// ------------------------------------------------------------

const categoryParent = alias(categories, "category_parent");

const categoriesConfig: ResourceConfig = {
  key: "categories",
  label: "Categories",
  singular: "Category",
  description:
    "The spirit tree: Whiskey → American Whiskey → Bourbon, and later Rum → Jamaican → Pot Still. A category's spirit type decides which specialist fields a label form shows.",
  columns: [
    nameColumn,
    { key: "parent", label: "Parent" },
    { key: "fieldGroup", label: "Spirit Type" },
    { key: "sortOrder", label: "Order", numeric: true, secondary: true },
    { key: "uses", label: "Labels", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    {
      kind: "reference",
      name: "parentId",
      label: "Parent Category",
      resource: "categories",
      excludeSelfAndDescendants: true,
      help: "Leave empty for a top-level category.",
      span: "half",
    },
    {
      kind: "select",
      name: "fieldGroup",
      label: "Spirit Type",
      required: true,
      options: FIELD_GROUPS.map((g) => ({ value: g, label: g[0]!.toUpperCase() + g.slice(1) })),
      help: "Which specialist fields a label in this category shows — a rum asks about esters and marque, a bourbon about char level.",
      span: "half",
    },
    {
      kind: "number",
      name: "sortOrder",
      label: "Sort Order",
      min: 0,
      step: 1,
      help: "Where this sits in pickers and lists. Low numbers first, ties fall back to the name — so Bourbon can sit above Rye instead of below Light Whiskey.",
      span: "half",
    },
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        parentId: categories.parentId,
        parent: categoryParent.name,
        fieldGroup: categories.fieldGroup,
        sortOrder: categories.sortOrder,
        uses: sql<number>`(select count(*)::int from ${expressions} where ${expressions.categoryId} = ${categories.id} and ${expressions.ownerId} = ${ownerId})`,
        // Shared rows: deleting one has to consider everyone's labels.
        usesAnywhere: sql<number>`(select count(*)::int from ${expressions} where ${expressions.categoryId} = ${categories.id})`,
      })
      .from(categories)
      .leftJoin(categoryParent, eq(categories.parentId, categoryParent.id))
      .orderBy(asc(categoryParent.name), asc(categories.sortOrder), asc(categories.name));

    return rows.map((r) => ({
      id: r.id,
      cells: { name: r.name, parent: r.parent, fieldGroup: r.fieldGroup, sortOrder: r.sortOrder, uses: r.uses },
      values: {
        name: r.name,
        slug: r.slug,
        parentId: r.parentId,
        fieldGroup: r.fieldGroup,
        sortOrder: r.sortOrder,
      },
      ...(r.usesAnywhere > 0
        ? { deleteBlockedBy: `${r.usesAnywhere} label${r.usesAnywhere === 1 ? " uses" : "s use"} this category` }
        : {}),
    }));
  },
  optionsFor: async () => ({ parentId: await categoryOptions() }),
  save: async (raw, id, _ownerId) => {
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    if (id !== null && input.parentId !== null) {
      const pairs = await db.select({ id: categories.id, parentId: categories.parentId }).from(categories);
      if (createsCycle(pairs, id, input.parentId)) {
        return { ok: false, error: "A category cannot be its own ancestor.", fieldErrors: { parentId: "Creates a loop." } };
      }
    }

    const slug = await resolveSlug({
      table: categories,
      column: categories.slug,
      idColumn: categories.id,
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const values = {
      name: input.name,
      slug,
      parentId: input.parentId,
      fieldGroup: input.fieldGroup,
      sortOrder: input.sortOrder,
    };

    if (id === null) {
      const [row] = await db.insert(categories).values(values).returning({ id: categories.id });
      return { ok: true, id: row!.id };
    }
    await db.update(categories).set(values).where(eq(categories.id, id));
    return { ok: true, id };
  },
  remove: async (id, _ownerId) => {
    await db.delete(categories).where(eq(categories.id, id));
  },
};

/** Shared by every account; the parameter keeps the loader signatures alike. */
async function categoryOptions(_ownerId?: number): Promise<Option[]> {
  const rows = await db
    .select({ value: categories.id, label: categories.name, slug: categories.slug, parentId: categories.parentId, parent: categoryParent.name })
    .from(categories)
    .leftJoin(categoryParent, eq(categories.parentId, categoryParent.id))
    .orderBy(asc(categoryParent.name), asc(categories.sortOrder), asc(categories.name));
  return rows.map((r) => ({
    value: r.value,
    label: r.label,
    slug: r.slug,
    parentId: r.parentId,
    ...(r.parent ? { hint: `in ${r.parent}` } : {}),
  }));
}

// ------------------------------------------------------------
// Companies
// ------------------------------------------------------------

const companyParent = alias(companies, "company_parent");

const companiesConfig: ResourceConfig = {
  key: "companies",
  label: "Companies",
  singular: "Company",
  description:
    "Who owns what. Self-referencing, so ownership chains work: Brown-Forman owns Old Forester. A brand and a distillery can both point at the same company.",
  columns: [
    nameColumn,
    { key: "parent", label: "Owned By" },
    { key: "where", label: "Location", secondary: true },
    { key: "brands", label: "Brands", numeric: true, secondary: true },
    { key: "distilleries", label: "Distilleries", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    {
      kind: "reference",
      name: "parentId",
      label: "Parent Company",
      resource: "companies",
      excludeSelfAndDescendants: true,
      help: "For ownership chains. Leave empty if it owns itself.",
      span: "full",
    },
    ...placeFields(),
    { kind: "text", name: "website", label: "Website", placeholder: "https://", span: "half" },
    notesField,
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: companies.id,
        name: companies.name,
        slug: companies.slug,
        parentId: companies.parentId,
        parent: companyParent.name,
        city: companies.city,
        state: companies.state,
        country: companies.country,
        website: companies.website,
        notes: companies.notes,
        brandCount: sql<number>`(select count(*)::int from ${brands} where ${brands.companyId} = ${companies.id})`,
        distilleryCount: sql<number>`(select count(*)::int from ${distilleries} where ${distilleries.companyId} = ${companies.id})`,
      })
      .from(companies)
      .leftJoin(companyParent, eq(companies.parentId, companyParent.id))
      .where(eq(companies.ownerId, ownerId))
      .orderBy(asc(companies.name));

    return rows.map((r) => ({
      id: r.id,
      cells: {
        name: r.name,
        parent: r.parent,
        where: formatPlace(r),
        brands: r.brandCount,
        distilleries: r.distilleryCount,
      },
      values: {
        name: r.name,
        slug: r.slug,
        parentId: r.parentId,
        city: r.city,
        state: r.state,
        country: r.country,
        website: r.website,
        notes: r.notes,
      },
    }));
  },
  optionsFor: async (ownerId) => ({ parentId: await companyOptions(ownerId) }),
  save: async (raw, id, ownerId, imported) => {
    const parsed = companySchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    if (id !== null && input.parentId !== null) {
      const pairs = await db
        .select({ id: companies.id, parentId: companies.parentId })
        .from(companies)
        .where(eq(companies.ownerId, ownerId));
      if (createsCycle(pairs, id, input.parentId)) {
        return { ok: false, error: "A company cannot own itself, directly or through a chain.", fieldErrors: { parentId: "Creates a loop." } };
      }
    }

    const slug = await resolveSlug({
      table: companies,
      column: companies.slug,
      idColumn: companies.id,
      scope: { column: companies.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const place = normalizeLocation(input);
    const coordinates = importedCoordinates(imported, place);
    const change = placeChange(id === null ? null : await currentLocation("companies", id, ownerId), place);
    const values = {
      name: input.name,
      slug,
      parentId: input.parentId,
      ...place,
      // A pin belongs to its place: a changed place clears it.
      ...(coordinates ?? (change.clear ? { latitude: null, longitude: null } : {})),
      website: input.website,
      notes: input.notes,
    };

    if (id === null) {
      const [row] = await db.insert(companies).values({ ...values, ownerId }).returning({ id: companies.id });
      return { ok: true, id: row!.id, ...(coordinates ? {} : pinFor(change, place)) };
    }
    const updated = await db
      .update(companies)
      .set(values)
      .where(and(eq(companies.id, id), eq(companies.ownerId, ownerId)))
      .returning({ id: companies.id });
    return updated.length > 0 ? { ok: true, id, ...(coordinates ? {} : pinFor(change, place)) } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    await db.delete(companies).where(and(eq(companies.id, id), eq(companies.ownerId, ownerId)));
  },
};

async function companyOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({
      value: companies.id,
      label: companies.name,
      parentId: companies.parentId,
      city: companies.city,
      state: companies.state,
      country: companies.country,
    })
    .from(companies)
    .where(eq(companies.ownerId, ownerId))
    .orderBy(asc(companies.name));
  return rows.map((r) => {
    const hint = formatPlace(r);
    return { value: r.value, label: r.label, parentId: r.parentId, ...(hint ? { hint } : {}) };
  });
}

// ------------------------------------------------------------
// Brands
// ------------------------------------------------------------

const brandsConfig: ResourceConfig = {
  key: "brands",
  label: "Brands",
  singular: "Brand",
  description:
    "The name on the label. Mark a brand as a non-distiller producer when it sources whiskey rather than distilling it — Pursuit Spirits, for instance.",
  columns: [
    nameColumn,
    { key: "company", label: "Company" },
    { key: "isNdp", label: "NDP" },
    { key: "uses", label: "Labels", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    { kind: "reference", name: "companyId", label: "Company", resource: "companies", span: "half" },
    {
      kind: "checkbox",
      name: "isNdp",
      label: "Non-Distiller Producer",
      help: "Sources whiskey rather than distilling it.",
      span: "half",
    },
    notesField,
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: brands.id,
        name: brands.name,
        slug: brands.slug,
        companyId: brands.companyId,
        company: companies.name,
        isNdp: brands.isNdp,
        notes: brands.notes,
        uses: sql<number>`(select count(*)::int from ${expressions} where ${expressions.brandId} = ${brands.id})`,
      })
      .from(brands)
      .leftJoin(companies, eq(brands.companyId, companies.id))
      .where(eq(brands.ownerId, ownerId))
      .orderBy(asc(brands.name));

    return rows.map((r) => ({
      id: r.id,
      cells: { name: r.name, company: r.company, isNdp: r.isNdp, uses: r.uses },
      values: { name: r.name, slug: r.slug, companyId: r.companyId, isNdp: r.isNdp, notes: r.notes },
      ...(r.uses > 0 ? { deleteBlockedBy: `${r.uses} label${r.uses === 1 ? " uses" : "s use"} this brand` } : {}),
    }));
  },
  optionsFor: async (ownerId) => ({ companyId: await companyOptions(ownerId) }),
  save: async (raw, id, ownerId) => {
    const parsed = brandSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const slug = await resolveSlug({
      table: brands,
      column: brands.slug,
      idColumn: brands.id,
      scope: { column: brands.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const values = { name: input.name, slug, companyId: input.companyId, isNdp: input.isNdp, notes: input.notes };

    if (id === null) {
      const [row] = await db.insert(brands).values({ ...values, ownerId }).returning({ id: brands.id });
      return { ok: true, id: row!.id };
    }
    const updated = await db
      .update(brands)
      .set(values)
      .where(and(eq(brands.id, id), eq(brands.ownerId, ownerId)))
      .returning({ id: brands.id });
    return updated.length > 0 ? { ok: true, id } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    await db.delete(brands).where(and(eq(brands.id, id), eq(brands.ownerId, ownerId)));
  },
};

// ------------------------------------------------------------
// Distilleries
// ------------------------------------------------------------

const distilleriesConfig: ResourceConfig = {
  key: "distilleries",
  label: "Distilleries",
  singular: "Distillery",
  description:
    "Where it was actually made. Expressions link to these many-to-many, so a blend of three distilleries shows up under all three.",
  columns: [
    nameColumn,
    { key: "company", label: "Company", secondary: true },
    { key: "where", label: "Location" },
    { key: "dspNumber", label: "DSP", secondary: true },
    { key: "nomNumber", label: "NOM", secondary: true },
    { key: "isDefunct", label: "Defunct" },
    { key: "uses", label: "Labels", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    { kind: "reference", name: "companyId", label: "Company", resource: "companies", span: "half" },
    { kind: "number", name: "founded", label: "Founded", min: 1600, max: 2200, step: 1, span: "half" },
    { kind: "checkbox", name: "isDefunct", label: "Defunct", help: "This distillery has permanently stopped distilling. Keep it available for historical labels.", span: "half" },
    ...placeFields(),
    {
      kind: "select",
      name: "region",
      label: "Scotch Region",
      options: [{ value: "", label: "None" }, ...SCOTCH_REGIONS.map((r) => ({ value: r, label: r }))],
      help: "Linking this distillery to a Scotch label adds its region to the label.",
      span: "half",
    },
    { kind: "text", name: "dspNumber", label: "DSP Number", placeholder: "DSP-KY-95", span: "half" },
    { kind: "text", name: "nomNumber", label: "NOM", placeholder: "1234", span: "half" },
    {
      kind: "textarea",
      name: "otherNames",
      label: "Other / Old Names",
      placeholder: "Bernheim (1999–2005)\nI.W. Harper Distillery (until 1999)",
      help: "Names it has gone by, one per line. Years in brackets are optional: (1980–1995), (from 1996) or (until 1985). A search finds its labels under any of them.",
    },
    notesField,
  ],
  list: async (ownerId) => {
    const olderNames = await db
      .select({
        distilleryId: distilleryNames.distilleryId,
        name: distilleryNames.name,
        yearFrom: distilleryNames.yearFrom,
        yearTo: distilleryNames.yearTo,
      })
      .from(distilleryNames)
      .innerJoin(distilleries, eq(distilleries.id, distilleryNames.distilleryId))
      .where(eq(distilleries.ownerId, ownerId))
      .orderBy(asc(distilleryNames.position), asc(distilleryNames.id));
    const olderById = new Map<number, typeof olderNames>();
    for (const entry of olderNames) olderById.set(entry.distilleryId, [...(olderById.get(entry.distilleryId) ?? []), entry]);

    const rows = await db
      .select({
        id: distilleries.id,
        name: distilleries.name,
        slug: distilleries.slug,
        companyId: distilleries.companyId,
        company: companies.name,
        city: distilleries.city,
        state: distilleries.state,
        country: distilleries.country,
        region: distilleries.region,
        dspNumber: distilleries.dspNumber,
        nomNumber: distilleries.nomNumber,
        founded: distilleries.founded,
        isDefunct: distilleries.isDefunct,
        disclosure: distilleries.disclosure,
        notes: distilleries.notes,
        uses: sql<number>`(select count(*)::int from ${expressionDistilleries} where ${expressionDistilleries.distilleryId} = ${distilleries.id})`,
      })
      .from(distilleries)
      .leftJoin(companies, eq(distilleries.companyId, companies.id))
      .where(eq(distilleries.ownerId, ownerId))
      .orderBy(asc(distilleries.name));

    return rows.map((r) => ({
      id: r.id,
      cells: {
        name: r.name,
        company: r.company,
        where: formatPlace(r),
        dspNumber: r.dspNumber,
        nomNumber: r.nomNumber,
        isDefunct: r.isDefunct,
        uses: r.uses,
      },
      values: {
        name: r.name,
        slug: r.slug,
        companyId: r.companyId,
        city: r.city,
        state: r.state,
        country: r.country,
        region: r.region,
        dspNumber: r.dspNumber,
        nomNumber: r.nomNumber,
        founded: r.founded,
        isDefunct: r.isDefunct,
        disclosure: r.disclosure,
        otherNames: otherNamesText(olderById.get(r.id) ?? []),
        notes: r.notes,
      },
    }));
  },
  optionsFor: async (ownerId) => ({ companyId: await companyOptions(ownerId) }),
  save: async (raw, id, ownerId, imported) => {
    const parsed = distillerySchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const slug = await resolveSlug({
      table: distilleries,
      column: distilleries.slug,
      idColumn: distilleries.id,
      scope: { column: distilleries.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const place = normalizeLocation(input);
    const coordinates = importedCoordinates(imported, place);
    const change = placeChange(id === null ? null : await currentLocation("distilleries", id, ownerId), place);
    const values = {
      name: input.name,
      slug,
      companyId: input.companyId,
      ...place,
      // A pin belongs to its place: a changed place clears it.
      ...(coordinates ?? (change.clear ? { latitude: null, longitude: null } : {})),
      // A distillery's country is optional: left blank it stays blank, and the Scotch region, DSP and NOM numbers (which belong to a
      // country) are kept only when one is given.
      region: input.country !== null && isScotchCountry(input.country) ? input.region : null,
      dspNumber: input.country !== null && normalizeCountry(input.country) === HOME_COUNTRY ? input.dspNumber : null,
      nomNumber: input.country !== null && normalizeCountry(input.country) === "Mexico" ? input.nomNumber : null,
      founded: input.founded,
      isDefunct: input.isDefunct,
      // How a distillery is known (named or undisclosed) is no longer a field on the web form. It is set only when
      // the caller sends it (the phone, the undisclosed flow); otherwise a new one is "named" by the column default
      // and an edit leaves it as it was, so editing "Undisclosed (Indiana)" does not turn it into a named one.
      ...(raw.disclosure !== undefined && raw.disclosure !== "" ? { disclosure: input.disclosure } : {}),
      notes: input.notes,
    };

    // Only the full form sends older names; inline "create new" leaves them alone.
    const otherNames = input.otherNames === undefined ? null : parseOtherNames(input.otherNames);
    if (otherNames?.error) return { ok: false, error: otherNames.error, fieldErrors: { otherNames: otherNames.error } };

    return db.transaction(async (tx) => {
      let target = id;
      if (target === null) {
        const [row] = await tx.insert(distilleries).values({ ...values, ownerId }).returning({ id: distilleries.id });
        target = row!.id;
      } else {
        const updated = await tx
          .update(distilleries)
          .set(values)
          .where(and(eq(distilleries.id, target), eq(distilleries.ownerId, ownerId)))
          .returning({ id: distilleries.id });
        if (updated.length === 0) return { ok: false as const, error: "That no longer exists." };
      }
      if (otherNames) await syncDistilleryNames(tx, target, otherNames.names);
      return { ok: true as const, id: target, ...(coordinates ? {} : pinFor(change, place)) };
    });
  },
  remove: async (id, ownerId) => {
    await db.delete(distilleries).where(and(eq(distilleries.id, id), eq(distilleries.ownerId, ownerId)));
  },
};

const DISCLOSURE_LABELS: Record<DistilleryDisclosure, string> = {
  named: "Named",
  undisclosed: "Undisclosed",
};

async function distilleryOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({
      value: distilleries.id,
      label: distilleries.name,
      state: distilleries.state,
      region: distilleries.region,
      country: distilleries.country,
      nomNumber: distilleries.nomNumber,
      disclosure: distilleries.disclosure,
      isDefunct: distilleries.isDefunct,
    })
    .from(distilleries)
    .where(eq(distilleries.ownerId, ownerId))
    .orderBy(asc(distilleries.name));
  // A named distillery's hint stays its state; a placeholder says what it is.
  return rows.map((r) => {
    const hint = [
      r.disclosure === "named" ? r.state : [DISCLOSURE_LABELS[r.disclosure], r.state].filter(Boolean).join(" · "),
      r.isDefunct ? "Defunct" : null,
    ].filter(Boolean).join(" · ");
    return {
      value: r.value,
      label: normalizeCountry(r.country) === "Mexico" && r.nomNumber
        ? `NOM-${r.nomNumber.replace(/^NOM-?/i, "")}: ${r.label}` : r.label,
      ...(r.country ? { country: r.country } : {}),
      ...(hint ? { hint } : {}),
      ...(r.disclosure === "undisclosed" ? { undisclosed: true } : {}),
      ...(r.region ? { region: r.region } : {}),
    };
  });
}

// ------------------------------------------------------------
// Mashbills
// ------------------------------------------------------------

const mashbillsConfig: ResourceConfig = {
  key: "mashbills",
  label: "Mashbills",
  singular: "Mashbill",
  description:
    "Recipes, stored once and reused, so you can ask what else uses the same recipe. Disclosed percentages usually add up to 100; select Partial disclosure when the remaining share is unknown. Any ingredient can go in. A distillery that keeps its recipe secret is entered under a reference name, with an estimated recipe if you have one. A label that says no more than High Rye or Wheated gets a Generic mashbill instead, with no recipe.",
  columns: [
    // A mashbill is its recipe; a secret or generic one shows its name instead.
    { key: "name", label: "Recipe" },
    { key: "style", label: "Style" },
    { key: "secret", label: "Secret" },
    { key: "generic", label: "Generic" },
    { key: "partial", label: "Partial" },
    { key: "uses", label: "Labels", numeric: true, secondary: true },
  ],
  // The grain list is rendered by GrainEditor, not as a FieldSpec — it is a
  // variable number of rows, which the field renderer has no shape for.
  fields: [
    {
      kind: "checkbox",
      name: "isSecret",
      label: "Secret mashbill",
      help: "The distillery does not publish it. Any recipe below is an estimate.",
      span: "half",
    },
    {
      kind: "checkbox",
      name: "isGeneric",
      label: "Generic",
      help: "A name and a style, such as High Rye or Wheated, with no recipe.",
      span: "half",
    },
    { kind: "checkbox", name: "isPartial", label: "Partial disclosure", help: "Only some grain shares are known. Leave the rest unknown rather than filling to 100%.", span: "half" },
    {
      kind: "text",
      name: "name",
      label: "Name",
      placeholder: "Buffalo Trace Wheated, High Rye",
      help: "Shown in place of the recipe.",
      span: "half",
      showWhenAny: ["isSecret", "isGeneric"],
    },
    notesField,
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: mashbills.id,
        name: mashbills.name,
        styleFamily: mashbills.styleFamily,
        styleLevel: mashbills.styleLevel,
        stylePicked: mashbills.stylePicked,
        isSecret: mashbills.isSecret,
        isGeneric: mashbills.isGeneric,
        isPartial: mashbills.isPartial,
        notes: mashbills.notes,
        uses: sql<number>`(select count(*)::int from ${expressionMashbills} where ${expressionMashbills.mashbillId} = ${mashbills.id})`,
      })
      .from(mashbills)
      .where(eq(mashbills.ownerId, ownerId))
      .orderBy(asc(mashbills.name), asc(mashbills.id));

    const grains = await db
      .select({
        mashbillId: mashbillGrains.mashbillId,
        grain: mashbillGrains.grain,
        percent: mashbillGrains.percent,
        position: mashbillGrains.position,
      })
      .from(mashbillGrains)
      .innerJoin(mashbills, eq(mashbills.id, mashbillGrains.mashbillId))
      .where(eq(mashbills.ownerId, ownerId))
      .orderBy(asc(mashbillGrains.mashbillId), asc(mashbillGrains.position));

    const byMashbill = new Map<number, Array<{ grain: string; percent: string; position: number }>>();
    for (const g of grains) {
      const list = byMashbill.get(g.mashbillId) ?? [];
      list.push({ grain: g.grain, percent: g.percent, position: g.position });
      byMashbill.set(g.mashbillId, list);
    }

    return rows.map((r) => {
      const mine = byMashbill.get(r.id) ?? [];
      const assignment = readAssignment(r.styleFamily, r.styleLevel);
      return {
        id: r.id,
        cells: {
          name: mashbillTitle(r, describeMashbill(mine) || "No recipe"),
          style: assignmentLabel(assignment),
          secret: r.isSecret,
          generic: r.isGeneric,
          partial: r.isPartial,
          uses: r.uses,
        },
        values: {
          name: r.name,
          // Blank is Automatic: only a hand pick is shown as chosen.
          styleChoice: r.stylePicked ? choiceOf(assignment) : "",
          isSecret: r.isSecret,
          isGeneric: r.isGeneric,
          isPartial: r.isPartial,
          notes: r.notes,
          // The editor reads this back out of its hidden field.
          grains: JSON.stringify(orderGrains(mine).map((g) => ({ grain: g.grain, percent: String(Number(g.percent)) }))),
        },
      };
    });
  },
  optionsFor: async () => ({}),
  save: async (raw, id, ownerId) => {
    const parsed = mashbillSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const values = {
      name: input.isSecret || input.isGeneric ? input.name : null,
      isSecret: input.isSecret,
      isGeneric: input.isGeneric,
      isPartial: input.isPartial && !input.isGeneric,
      notes: input.notes,
    };
    // A style has no recipe, whatever the form still carried.
    const grains = input.isGeneric ? [] : input.grains;
    const styleOf = (picked: Assignment | null) => styleColumns({ grains, isPartial: values.isPartial, isGeneric: values.isGeneric, picked });

    const duplicate = await findDuplicateMashbill(ownerId, id, values.name, grains);
    if (duplicate) return duplicate;

    /*
     * Grains are replaced wholesale inside one transaction. The sum trigger is
     * DEFERRABLE, so the delete-then-insert passes through a total of 0 and is
     * only judged at commit — which is exactly why it is deferrable.
     */
    return db.transaction(async (tx) => {
      let picked = input.styleChoice ?? null;
      // An edit that does not mention the style keeps a stored pick. The row is locked first, as the update would.
      if (id !== null && input.styleChoice === undefined) {
        const [stored] = await tx
          .select({ family: mashbills.styleFamily, level: mashbills.styleLevel, picked: mashbills.stylePicked })
          .from(mashbills)
          .where(and(eq(mashbills.id, id), eq(mashbills.ownerId, ownerId)))
          .for("update");
        if (stored?.picked) picked = readAssignment(stored.family, stored.level);
      }
      const styles = styleOf(picked);
      const [row] =
        id === null
          ? await tx.insert(mashbills).values({ ...values, ...styles, ownerId }).returning({ id: mashbills.id })
          : await tx
              .update(mashbills)
              .set({ ...values, ...styles })
              .where(and(eq(mashbills.id, id), eq(mashbills.ownerId, ownerId)))
              .returning({ id: mashbills.id });
      if (!row) return { ok: false, error: "That no longer exists." };
      const mashbillId = row.id;

      await tx.delete(mashbillGrains).where(eq(mashbillGrains.mashbillId, mashbillId));
      if (grains.length > 0) {
        await tx.insert(mashbillGrains).values(
          grains.map((g, position) => ({
            mashbillId,
            grain: g.grain,
            percent: String(g.percent),
            position,
          })),
        );
      }
      return { ok: true as const, id: mashbillId };
    });
  },
  remove: async (id, ownerId) => {
    await db.delete(mashbills).where(and(eq(mashbills.id, id), eq(mashbills.ownerId, ownerId)));
  },
};

/**
 * The same mashbill twice splits its labels between two rows, so "what else
 * uses this recipe" stops having one answer. A secret or generic mashbill is
 * the same as another one with its name; any other is the same as one with
 * its recipe — the same grains in the same amounts, however they were typed.
 *
 * Names are also held unique by the database (drizzle/0025). Recipes are rows
 * of a child table, which no index can compare, so they are checked here.
 */
async function findDuplicateMashbill(
  ownerId: number,
  id: number | null,
  name: string | null,
  grains: ReadonlyArray<{ grain: string; percent: number }>,
): Promise<SaveOutcome | null> {
  const others = and(eq(mashbills.ownerId, ownerId), id === null ? undefined : ne(mashbills.id, id));

  if (name !== null) {
    const [taken] = await db
      .select({ id: mashbills.id })
      .from(mashbills)
      .where(and(others, or(mashbills.isSecret, mashbills.isGeneric), sql`${mashbills.name} = ${name}::citext`))
      .limit(1);
    return taken
      ? { ok: false, error: `There is already a mashbill called ${name}.`, fieldErrors: { name: "Already taken." } }
      : null;
  }

  const key = recipeKey(grains);
  const rows = await db
    .select({
      // `${mashbills}.id`, not `${mashbills.id}`: on a one-table select Drizzle
      // leaves the column bare, and inside the subquery a bare id is the grain's.
      recipe: sql<string | null>`(
        select string_agg(g.grain || ':' || g.percent, '|' order by g.position)
          from ${mashbillGrains} g where g.mashbill_id = ${mashbills}.id
      )`,
    })
    .from(mashbills)
    .where(and(others, not(mashbills.isSecret), not(mashbills.isGeneric)));
  for (const row of rows) {
    const theirs = parseRecipe(row.recipe);
    if (theirs.length > 0 && recipeKey(theirs) === key) {
      const message = `That recipe is already a mashbill: ${describeMashbill(theirs)}. Use that one instead.`;
      return { ok: false, error: message, fieldErrors: { grains: message } };
    }
  }
  return null;
}

/** The `grain:percent|…` string the recipe subqueries build. */
function parseRecipe(raw: string | null): Array<{ grain: string; percent: string }> {
  return (raw ?? "")
    .split("|")
    .filter(Boolean)
    .map((part) => {
      const [grain = "", percent = "0"] = part.split(":");
      return { grain, percent };
    });
}

// ------------------------------------------------------------
// Finishes
// ------------------------------------------------------------

const finishesConfig: ResourceConfig = {
  key: "finishes",
  label: "Finishes / Cask Types",
  singular: "Finish / Cask Type",
  description: "Reusable cask choices such as French oak or PX sherry. A label can list several; only spirit forms that call them Finishes treat the sequence as meaningful.",
  columns: [
    nameColumn,
    { key: "finishType", label: "Type" },
    { key: "uses", label: "Labels", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    {
      kind: "select",
      name: "finishType",
      label: "Type",
      required: true,
      options: FINISH_TYPES.map((t) => ({ value: t, label: t[0]!.toUpperCase() + t.slice(1) })),
      span: "half",
    },
    notesField,
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: finishes.id,
        name: finishes.name,
        slug: finishes.slug,
        finishType: finishes.finishType,
        notes: finishes.notes,
        uses: sql<number>`(select count(*)::int from ${expressionFinishes} where ${expressionFinishes.finishId} = ${finishes.id})`,
      })
      .from(finishes)
      .where(eq(finishes.ownerId, ownerId))
      .orderBy(asc(finishes.name));

    return rows.map((r) => ({
      id: r.id,
      cells: { name: r.name, finishType: r.finishType, uses: r.uses },
      values: { name: r.name, slug: r.slug, finishType: r.finishType, notes: r.notes },
    }));
  },
  optionsFor: async () => ({}),
  save: async (raw, id, ownerId) => {
    const parsed = finishSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const slug = await resolveSlug({
      table: finishes,
      column: finishes.slug,
      idColumn: finishes.id,
      scope: { column: finishes.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const values = { name: input.name, slug, finishType: input.finishType, notes: input.notes };

    if (id === null) {
      const [row] = await db.insert(finishes).values({ ...values, ownerId }).returning({ id: finishes.id });
      return { ok: true, id: row!.id };
    }
    const updated = await db
      .update(finishes)
      .set(values)
      .where(and(eq(finishes.id, id), eq(finishes.ownerId, ownerId)))
      .returning({ id: finishes.id });
    return updated.length > 0 ? { ok: true, id } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    await db.delete(finishes).where(and(eq(finishes.id, id), eq(finishes.ownerId, ownerId)));
  },
};

const cooperagesConfig: ResourceConfig = {
  key: "cooperages",
  label: "Cooperages",
  singular: "Cooperage",
  description: "Makers of casks and barrels used to mature whisky.",
  columns: [nameColumn, { key: "where", label: "Location" }, { key: "uses", label: "Labels", numeric: true, secondary: true }],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    ...placeFields(),
    notesField,
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: cooperages.id,
        name: cooperages.name,
        slug: cooperages.slug,
        city: cooperages.city,
        state: cooperages.state,
        country: cooperages.country,
        notes: cooperages.notes,
        uses: sql<number>`(select count(*)::int from ${expressions} where ${expressions.cooperageId} = ${cooperages.id})`,
      })
      .from(cooperages)
      .where(eq(cooperages.ownerId, ownerId))
      .orderBy(asc(cooperages.name));
    return rows.map((r) => ({
      id: r.id,
      cells: { name: r.name, where: formatPlace(r), uses: r.uses },
      values: { name: r.name, slug: r.slug, city: r.city, state: r.state, country: r.country, notes: r.notes },
    }));
  },
  optionsFor: async () => ({}),
  save: async (raw, id, ownerId, imported) => {
    const parsed = cooperageSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;
    const slug = await resolveSlug({
      table: cooperages,
      column: cooperages.slug,
      idColumn: cooperages.id,
      scope: { column: cooperages.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });
    const place = normalizeLocation(input);
    const coordinates = importedCoordinates(imported, place);
    const change = placeChange(id === null ? null : await currentLocation("cooperages", id, ownerId), place);
    const values = { name: input.name, slug, ...place, ...(coordinates ?? (change.clear ? { latitude: null, longitude: null } : {})), notes: input.notes };
    if (id === null) {
      const [row] = await db.insert(cooperages).values({ ...values, ownerId }).returning({ id: cooperages.id });
      return { ok: true, id: row!.id, ...(coordinates ? {} : pinFor(change, place)) };
    }
    const updated = await db
      .update(cooperages)
      .set(values)
      .where(and(eq(cooperages.id, id), eq(cooperages.ownerId, ownerId)))
      .returning({ id: cooperages.id });
    return updated.length > 0 ? { ok: true, id, ...(coordinates ? {} : pinFor(change, place)) } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    await db.delete(cooperages).where(and(eq(cooperages.id, id), eq(cooperages.ownerId, ownerId)));
  },
};

// ------------------------------------------------------------
// Ingredients
// ------------------------------------------------------------

/** Links that exist only because an amaro style put the botanical there; a save re-adds them by name. */
const styleLinkCount = sql<number>`(select count(*)::int from expression_ingredients ei where ei.ingredient_id = "ingredients"."id" and ei.is_manual = false)`;
const labelsUsing = sql<number>`(select count(*)::int from expression_ingredients ei where ei.ingredient_id = "ingredients"."id")`;

const ingredientsConfig: ResourceConfig = {
  key: "ingredients",
  label: "Ingredients",
  singular: "Ingredient",
  description:
    "What goes into a spirit: rum and gin bases, botanicals, magueys, distillates and flavors. A name you add here is suggested in every label form for that kind.",
  columns: [
    nameColumn,
    { key: "kind", label: "Kind" },
    { key: "family", label: "Family", secondary: true },
    { key: "uses", label: "Labels", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    {
      kind: "select",
      name: "kind",
      label: "Kind",
      required: true,
      options: [
        { value: "", label: "Choose a kind" },
        ...INGREDIENT_KINDS.map((kind) => ({ value: kind, label: INGREDIENT_KIND_LABELS[kind] })),
      ],
      help: "Fixed once the ingredient exists.",
      span: "half",
    },
    {
      kind: "select",
      name: "family",
      label: "Family",
      options: [{ value: "", label: "Not set" }, ...FAMILIES.map((f) => ({ value: f, label: f[0]!.toUpperCase() + f.slice(1) }))],
      help: "Calvados takes apple or pear; Cognac and Armagnac take grape.",
      span: "half",
    },
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: ingredients.id,
        name: ingredients.name,
        kind: ingredients.kind,
        family: ingredients.family,
        uses: labelsUsing,
        styleLinks: styleLinkCount,
      })
      .from(ingredients)
      .where(eq(ingredients.ownerId, ownerId))
      .orderBy(asc(ingredients.kind), asc(ingredients.name));
    return rows.map((r) => {
      const lock = lockFor(r);
      return {
        id: r.id,
        cells: { name: r.name, kind: INGREDIENT_KIND_LABELS[r.kind], family: r.family, uses: r.uses },
        values: { name: r.name, kind: r.kind, family: r.family ?? "" },
        ...(lock ? { locked: lock } : {}),
        ...(r.uses > 0 ? { deleteBlockedBy: `${r.uses} label${r.uses === 1 ? " uses" : "s use"} this ingredient` } : {}),
      };
    });
  },
  optionsFor: async () => ({}),
  save: async (raw, id, ownerId) => {
    let kind = raw.kind;
    let existingFamily: string | null | undefined;
    let existingUses = 0;
    if (id !== null) {
      const [existing] = await db
        .select({ kind: ingredients.kind, name: ingredients.name, family: ingredients.family, styleLinks: styleLinkCount, uses: labelsUsing })
        .from(ingredients)
        .where(and(eq(ingredients.id, id), eq(ingredients.ownerId, ownerId)))
        .limit(1);
      if (!existing) return { ok: false, error: "That no longer exists." };
      const lock = lockFor(existing);
      if (lock) return { ok: false, error: lock.reason };
      // The form hides Kind on edit; a request that sends one anyway is overridden here.
      kind = existing.kind;
      existingFamily = existing.family;
      existingUses = existing.uses;
    }
    const parsed = ingredientSchema.safeParse({ ...raw, kind });
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;
    // A label's category decides which families it accepts (Cognac takes grape only), and the picker
    // drops a rejected ingredient on the next label save. So a family can't change under a label.
    if (existingFamily !== undefined && input.family !== existingFamily && existingUses > 0) {
      const error = `${existingUses} label${existingUses === 1 ? " uses" : "s use"} this ingredient, so its family can't change.`;
      return { ok: false, error, fieldErrors: { family: error } };
    }

    const reserved = reservedNameError(input.kind, input.name);
    if (reserved) return { ok: false, error: reserved, fieldErrors: { name: reserved } };

    const [clash] = await db
      .select({ id: ingredients.id })
      .from(ingredients)
      .where(
        and(
          eq(ingredients.ownerId, ownerId),
          eq(ingredients.kind, input.kind),
          eq(ingredients.name, input.name),
          id !== null ? ne(ingredients.id, id) : undefined,
        ),
      )
      .limit(1);
    if (clash) return { ok: false, error: "Already exists.", fieldErrors: { name: "Already exists." } };

    if (id === null) {
      const [row] = await db
        .insert(ingredients)
        .values({ ownerId, kind: input.kind, name: input.name, family: input.family })
        .returning({ id: ingredients.id });
      return { ok: true, id: row!.id };
    }
    const updated = await db
      .update(ingredients)
      .set({ name: input.name, family: input.family })
      .where(and(eq(ingredients.id, id), eq(ingredients.ownerId, ownerId)))
      .returning({ id: ingredients.id });
    return updated.length > 0 ? { ok: true, id } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    const [row] = await db
      .select({ kind: ingredients.kind, name: ingredients.name, styleLinks: styleLinkCount, uses: labelsUsing })
      .from(ingredients)
      .where(and(eq(ingredients.id, id), eq(ingredients.ownerId, ownerId)))
      .limit(1);
    if (!row) return;
    const lock = lockFor(row);
    if (lock && !lock.allowDelete) throw new AdminRuleError(lock.reason);
    // Lock the row first. A label save links an ingredient with a key-share lock on it, which this
    // FOR UPDATE waits out (or blocks until it commits). The delete below is a new statement, so its
    // NOT EXISTS then sees that link; without the lock the cascade would strip a just-committed link.
    const deleted = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ id: ingredients.id })
        .from(ingredients)
        .where(and(eq(ingredients.id, id), eq(ingredients.ownerId, ownerId)))
        .for("update");
      if (!locked) return [];
      return tx
        .delete(ingredients)
        .where(
          and(
            eq(ingredients.id, id),
            notExists(tx.select({ one: sql`1` }).from(expressionIngredients).where(eq(expressionIngredients.ingredientId, id))),
          ),
        )
        .returning({ id: ingredients.id });
    });
    if (deleted.length === 0) {
      const n = Math.max(row.uses, 1);
      throw new AdminRuleError(`${n} label${n === 1 ? " uses" : "s use"} this ingredient`);
    }
  },
};

// ------------------------------------------------------------
// Stores
// ------------------------------------------------------------

const storesConfig: ResourceConfig = {
  key: "stores",
  label: "Stores",
  singular: "Store",
  description:
    "Where you bought it. Name and location together have to be unique, so two branches can share a name. An online store can leave the location blank.",
  columns: [
    nameColumn,
    { key: "where", label: "Location" },
    { key: "isOnline", label: "Online" },
    { key: "uses", label: "Bottles", numeric: true, secondary: true },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    ...placeFields(),
    { kind: "checkbox", name: "isOnline", label: "Online Retailer", span: "half" },
    { kind: "text", name: "url", label: "Website", placeholder: "https://", span: "full" },
    notesField,
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: stores.id,
        name: stores.name,
        slug: stores.slug,
        city: stores.city,
        state: stores.state,
        country: stores.country,
        isOnline: stores.isOnline,
        url: stores.url,
        notes: stores.notes,
        uses: sql<number>`(select count(*)::int from ${bottles} where ${bottles.storeId} = ${stores.id})`,
      })
      .from(stores)
      .where(eq(stores.ownerId, ownerId))
      .orderBy(asc(stores.name));

    return rows.map((r) => ({
      id: r.id,
      cells: { name: r.name, where: formatPlace(r), isOnline: r.isOnline, uses: r.uses },
      values: {
        name: r.name,
        slug: r.slug,
        city: r.city,
        state: r.state,
        country: r.country,
        isOnline: r.isOnline,
        url: r.url,
        notes: r.notes,
      },
    }));
  },
  optionsFor: async () => ({}),
  save: async (raw, id, ownerId, imported) => {
    const parsed = storeSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const slug = await resolveSlug({
      table: stores,
      column: stores.slug,
      idColumn: stores.id,
      scope: { column: stores.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const place = normalizeLocation(input);
    const coordinates = importedCoordinates(imported, place, input.isOnline);
    // An online store has no pin: placeChange clears any it had and never asks for a lookup.
    const change = placeChange(id === null ? null : await currentLocation("stores", id, ownerId), place, { online: input.isOnline });
    const values = {
      name: input.name,
      slug,
      ...place,
      ...(coordinates ?? (change.clear ? { latitude: null, longitude: null } : {})),
      isOnline: input.isOnline,
      url: input.url,
      notes: input.notes,
    };

    if (id === null) {
      const [row] = await db.insert(stores).values({ ...values, ownerId }).returning({ id: stores.id });
      return { ok: true, id: row!.id, ...(coordinates ? {} : pinFor(change, place)) };
    }
    const updated = await db
      .update(stores)
      .set(values)
      .where(and(eq(stores.id, id), eq(stores.ownerId, ownerId)))
      .returning({ id: stores.id });
    return updated.length > 0 ? { ok: true, id, ...(coordinates ? {} : pinFor(change, place)) } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    await db.delete(stores).where(and(eq(stores.id, id), eq(stores.ownerId, ownerId)));
  },
};

// ------------------------------------------------------------
// Tags
// ------------------------------------------------------------

const tagsConfig: ResourceConfig = {
  key: "tags",
  label: "Tags",
  singular: "Tag",
  description: "Free-form labels for the field you did not anticipate: Dusty, Gift, Travel Retail, Daily Pour.",
  columns: [nameColumn, { key: "color", label: "Colour" }, { key: "uses", label: "Bottles", numeric: true }],
  fields: [
    { kind: "text", name: "name", label: "Name", required: true, span: "half" },
    slugField,
    { kind: "text", name: "color", label: "Colour", placeholder: "#b5651d", help: "A hex colour, or leave blank.", span: "half" },
  ],
  list: async (ownerId) => {
    const rows = await db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        color: tags.color,
        uses: sql<number>`(select count(*)::int from ${bottleTags} where ${bottleTags.tagId} = ${tags.id})`,
      })
      .from(tags)
      .where(eq(tags.ownerId, ownerId))
      .orderBy(asc(tags.name));

    return rows.map((r) => ({
      id: r.id,
      cells: { name: r.name, color: r.color, uses: r.uses },
      values: { name: r.name, slug: r.slug, color: r.color },
    }));
  },
  optionsFor: async () => ({}),
  save: async (raw, id, ownerId) => {
    const parsed = tagSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const slug = await resolveSlug({
      table: tags,
      column: tags.slug,
      idColumn: tags.id,
      scope: { column: tags.ownerId, value: ownerId },
      requested: input.slug,
      fallbackFrom: input.name,
      ...(id !== null ? { excludeId: id } : {}),
    });

    const values = { name: input.name, slug, color: input.color };

    if (id === null) {
      const [row] = await db.insert(tags).values({ ...values, ownerId }).returning({ id: tags.id });
      return { ok: true, id: row!.id };
    }
    const updated = await db
      .update(tags)
      .set(values)
      .where(and(eq(tags.id, id), eq(tags.ownerId, ownerId)))
      .returning({ id: tags.id });
    return updated.length > 0 ? { ok: true, id } : { ok: false, error: "That no longer exists." };
  },
  remove: async (id, ownerId) => {
    await db.delete(tags).where(and(eq(tags.id, id), eq(tags.ownerId, ownerId)));
  },
};

// ------------------------------------------------------------

export const RESOURCES: Record<ResourceKey, ResourceConfig> = {
  categories: categoriesConfig,
  companies: companiesConfig,
  brands: brandsConfig,
  distilleries: distilleriesConfig,
  mashbills: mashbillsConfig,
  finishes: finishesConfig,
  cooperages: cooperagesConfig,
  ingredients: ingredientsConfig,
  stores: storesConfig,
  tags: tagsConfig,
};

async function brandOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({ value: brands.id, label: brands.name, companyId: brands.companyId, hint: companies.name })
    .from(brands)
    .leftJoin(companies, eq(brands.companyId, companies.id))
    .where(eq(brands.ownerId, ownerId))
    .orderBy(asc(brands.name));
  return rows.map((r) => ({
    value: r.value, label: r.label,
    ...(r.companyId !== null ? { companyId: r.companyId } : {}),
    ...(r.hint ? { hint: r.hint } : {}),
  }));
}

async function finishOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({ value: finishes.id, label: finishes.name, hint: finishes.finishType })
    .from(finishes)
    .where(eq(finishes.ownerId, ownerId))
    .orderBy(asc(finishes.name));
  return rows.map((r) => ({ value: r.value, label: r.label, hint: r.hint }));
}

async function cooperageOptions(ownerId: number): Promise<Option[]> {
  return db
    .select({ value: cooperages.id, label: cooperages.name })
    .from(cooperages)
    .where(eq(cooperages.ownerId, ownerId))
    .orderBy(asc(cooperages.name));
}

async function storeOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({ value: stores.id, label: stores.name, city: stores.city, state: stores.state, country: stores.country })
    .from(stores)
    .where(eq(stores.ownerId, ownerId))
    .orderBy(asc(stores.name));
  return rows.map((r) => {
    const hint = formatPlace(r);
    return { value: r.value, label: r.label, ...(hint ? { hint } : {}) };
  });
}

/**
 * A mashbill is labelled by its recipe, or by its name when secret or generic. They are
 * also not exclusive to one distillery — the same recipe name gets reused
 * across producers — so no distillery shows up here; that correlation is
 * per-label (issue #13), picked in the expression form instead.
 */
async function mashbillOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({
      value: mashbills.id,
      name: mashbills.name,
      styleFamily: mashbills.styleFamily,
      styleLevel: mashbills.styleLevel,
      isSecret: mashbills.isSecret,
      isGeneric: mashbills.isGeneric,
      // string_agg keeps this one query rather than one per mashbill.
      recipe: sql<string | null>`(
        select string_agg(g.grain || ':' || g.percent, '|' order by g.position)
          from ${mashbillGrains} g where g.mashbill_id = ${mashbills}.id
      )`,
    })
    .from(mashbills)
    .where(eq(mashbills.ownerId, ownerId))
    .orderBy(asc(mashbills.name), asc(mashbills.id));

  return rows.map((r) => {
    const grains = parseRecipe(r.recipe);
    const recipe = describeMashbill(grains);
    const label = mashbillTitle(r, recipe || "No recipe");
    const assignment = readAssignment(r.styleFamily, r.styleLevel);
    const style = assignment.family === "unknown" ? "" : assignmentLabel(assignment);
    const hint = [r.isGeneric ? "Generic" : label !== recipe ? recipe : "", style].filter(Boolean).join(" · ");
    return { value: r.value, label, grains, ...(hint ? { hint } : {}) };
  });
}

async function tagOptions(ownerId: number): Promise<Option[]> {
  const rows = await db
    .select({ value: tags.id, label: tags.name })
    .from(tags)
    .where(eq(tags.ownerId, ownerId))
    .orderBy(asc(tags.name));
  return rows;
}

export const REFERENCE_OPTION_LOADERS = {
  categories: categoryOptions,
  companies: companyOptions,
  brands: brandOptions,
  distilleries: distilleryOptions,
  mashbills: mashbillOptions,
  finishes: finishOptions,
  cooperages: cooperageOptions,
  stores: storeOptions,
  tags: tagOptions,
} as const;
