import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { brands, categories, expressions } from "@/db/schema";
import { syncExpressionNames } from "@/lib/other-names-store";
import type { ReleaseInput } from "@/lib/releases";
import { deleteStoredPhotos, syncExpressionReleases, type StoredPhoto } from "@/lib/releases-store";
import type { OtherName } from "@/lib/other-names";
import { findOrCreateBrand } from "./brand";
import { categoryFieldGroups, categoryKindsById } from "./queries";
import { alwaysSingleBarrelApplies, nameContextFor, nameRuleColumns, withBondProof } from "./rules";
import { FinishPairsInvalid } from "./finish-pairs";
import { replaceIngredients, replaceLinks, writableValues, type Links } from "./save";
import type { IngredientChoice } from "./spirit-details";
import { expressionSchema } from "./schema";
import { BRANDY_MINIMUM_YEARS, UNDER_A_YEAR_CLASSES, fixedIngredient, isAgaveKind, TEQUILA_CLASS_LABELS, type TequilaClass } from "./spirit-details";
import { isGinKind } from "./gin-details";
import { writableLabelFacts } from "./writable-facts";

/**
 * Editing a label from the phone (spec 2026-10-08-edit-facts-design.md, sections 1 and 2): any of the facts
 * below, partially, validated by the same field rules as the web form. A label is unique by brand and name
 * (the name compared without regard to case), so a change that would collide is stopped and reports the
 * label it collides with, which is what the merge offers to resolve.
 */
export const labelFactsSchema = expressionSchema.pick({
  brandId: true,
  categoryId: true,
  name: true,
  proof: true,
  ageYears: true,
  ageMonths: true,
  ageDays: true,
  ageStatement: true,
  tequilaClass: true,
  brandyGrade: true,
  ginStyle: true,
  isAgedGin: true,
  isNas: true,
  isStraight: true,
  isCaskStrength: true,
  alwaysSingleBarrel: true,
  isBottledInBond: true,
  molassesOrCane: true,
  description: true,
  sizeMl: true,
  msrp: true,
  upc: true,
  barrelFilledOn: true,
  bottledOn: true,
  isStillProof: true,
  regions: true,
});

export type LabelFacts = Partial<ReturnType<typeof labelFactsSchema.parse>>;

export type LabelPatch = {
  facts: LabelFacts;
  /** A brand by name: found (any case) or created, in the same transaction as the label. Instead of `facts.brandId`. */
  brand?: string;
  /** The three ordered lists together, as `replaceLinks` rewrites them. */
  links?: Links;
  ingredients?: IngredientChoice[];
  /** The label's older names, exactly; see `syncExpressionNames`. */
  otherNames?: OtherName[];
  /** The label's vintages, exactly (the bulk editor's; the phone does not send them): see `syncExpressionReleases`. */
  releases?: ReleaseInput[];
};

export type LabelPatchResult =
  | { ok: true }
  | { ok: false; kind: "gone" }
  | { ok: false; kind: "invalid"; field: string; message: string }
  | { ok: false; kind: "name_taken"; existing: { id: number; title: string } };

/** Postgres's error code, found through drizzle's wrapper the way mapDbError does. */
function pgCode(error: unknown): string | null {
  let cursor: unknown = error;
  for (let depth = 0; depth < 5 && typeof cursor === "object" && cursor !== null; depth += 1) {
    const candidate = cursor as { code?: unknown; cause?: unknown };
    if (typeof candidate.code === "string") return candidate.code;
    cursor = candidate.cause;
  }
  return null;
}

async function labelCalled(ownerId: number, brandId: number, name: string, exceptId: number, query: Pick<typeof db, "select"> = db) {
  const [row] = await query
    .select({ id: expressions.id, name: expressions.name, brand: brands.name })
    .from(expressions)
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .where(and(eq(expressions.ownerId, ownerId), eq(expressions.brandId, brandId), eq(expressions.name, name), ne(expressions.id, exceptId)))
    .limit(1);
  return row ? { id: row.id, title: `${row.brand} ${row.name}` } : null;
}

export async function patchLabel(ownerId: number, id: number, patch: LabelPatch): Promise<LabelPatchResult> {
  try {
    let removedPhotos: StoredPhoto[] = [];
    const result = await db.transaction(async (tx): Promise<LabelPatchResult> => {
      const [current] = await tx
        .select({
          brandId: expressions.brandId,
          name: expressions.name,
          categoryId: expressions.categoryId,
          proof: expressions.proof,
          entryProof: expressions.entryProof,
          ageYears: expressions.ageYears,
          ageMonths: expressions.ageMonths,
          ageDays: expressions.ageDays,
          ageStatement: expressions.ageStatement,
          isNas: expressions.isNas,
          isStraight: expressions.isStraight,
          isBottledInBond: expressions.isBottledInBond,
          isCaskStrength: expressions.isCaskStrength,
          alwaysSingleBarrel: expressions.alwaysSingleBarrel,
          isAged: expressions.isAged,
          isAgedGin: expressions.isAgedGin,
        })
        .from(expressions)
        .where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId)))
        .for("update")
        .limit(1);
      if (!current) return { ok: false, kind: "gone" };

      const { facts } = patch;
      if (facts.categoryId !== undefined && (await tx.$count(categories, eq(categories.id, facts.categoryId))) === 0) {
        return { ok: false, kind: "invalid", field: "categoryId", message: "Choose a category." };
      }

      // Which brand the label ends up under. A brand named but not yet existing is created only after the clash check.
      let brandId = current.brandId;
      let newBrandName: string | null = null;
      if (facts.brandId !== undefined) {
        if ((await tx.$count(brands, and(eq(brands.id, facts.brandId), eq(brands.ownerId, ownerId)))) === 0) {
          return { ok: false, kind: "invalid", field: "brandId", message: "Choose one of your brands." };
        }
        brandId = facts.brandId;
      } else if (patch.brand !== undefined) {
        const [found] = await tx
          .select({ id: brands.id })
          .from(brands)
          .where(and(eq(brands.ownerId, ownerId), eq(brands.name, patch.brand)))
          .limit(1);
        if (found) brandId = found.id;
        else newBrandName = patch.brand;
      }

      const name = facts.name ?? current.name;
      if (newBrandName === null && (brandId !== current.brandId || name.toLowerCase() !== current.name.toLowerCase())) {
        const taken = await labelCalled(ownerId, brandId, name, id, tx);
        if (taken) return { ok: false, kind: "name_taken", existing: taken };
      }
      if (newBrandName !== null) brandId = await findOrCreateBrand(tx, ownerId, newBrandName);

      // The same category rules as the web form's save: only the columns the category writes (vodka has no aging),
      // and Bottled In Bond is 100 proof whatever was sent, including on a label that already is.
      const categoryId = facts.categoryId ?? current.categoryId;
      const kinds = await categoryKindsById(tx);
      const kind = kinds[categoryId] ?? "other";
      const [category] = await tx
        .select({ fieldGroup: categories.fieldGroup })
        .from(categories)
        .where(eq(categories.id, categoryId))
        .limit(1);
      const { brandId: _ignored, ...sent } = facts;
      // A name that starts to say Cask Strength, Bonded or Full Proof (or a category that makes it count) does what the web form does.
      const byName =
        facts.name !== undefined || facts.categoryId !== undefined
          ? nameRuleColumns(current, sent, ((groups, kinds) => (values: Record<string, unknown>) => nameContextFor(values, groups, kinds))(
              await categoryFieldGroups(tx),
              kinds,
            ))
          : {};
      const allowed = writableLabelFacts(category?.fieldGroup ?? "other", kind);
      const columns = withBondProof(writableValues({ ...byName, ...sent }, allowed), current.isBottledInBond);
      if (isAgaveKind(kind)) {
        delete columns.barrelFilledOn; delete columns.bottledOn; delete columns.isNas;
      }
      if (!isAgaveKind(kind)) delete columns.tequilaClass;
      if (!BRANDY_MINIMUM_YEARS[kind]) delete columns.brandyGrade;
      if (!isGinKind(kind)) delete columns.ginStyle;
      if (!isGinKind(kind)) delete columns.isAgedGin;
      if (isGinKind(kind)) {
        delete columns.barrelFilledOn; delete columns.bottledOn; delete columns.ageStatement; delete columns.ageDays;
      }
      if (kind === "tequila" && facts.tequilaClass !== undefined) {
        columns.ageStatement = facts.tequilaClass ? TEQUILA_CLASS_LABELS[facts.tequilaClass as TequilaClass] : null;
        columns.isNas = false;
      }
      if (isAgaveKind(kind) && UNDER_A_YEAR_CLASSES.includes(facts.tequilaClass ?? "")) columns.ageYears = null;
      if (BRANDY_MINIMUM_YEARS[kind] && facts.brandyGrade !== undefined) columns.ageStatement = facts.brandyGrade;
      // The sheet's derived-age flag (the forms' `ageYearsSource`): only a whiskey keeps one.
      const source = (facts as { ageYearsSource?: "entered" | "derived" }).ageYearsSource;
      if (source !== undefined && (category?.fieldGroup ?? "other") === "whiskey") columns.ageYearsSource = source;
      // The origin of an amaro or liqueur is remembered as typed (or not), so a linked distillery's place does not overwrite it.
      if (category?.fieldGroup === "amaro" || category?.fieldGroup === "liqueur") {
        const manual = facts as { originCountryManual?: boolean; originRegionManual?: boolean };
        if (manual.originCountryManual !== undefined) columns.originCountryManual = manual.originCountryManual;
        if (manual.originRegionManual !== undefined) columns.originRegionManual = manual.originRegionManual;
      }
      // The phone knows no Aged toggle for rum: an age or NAS it sends marks the label aged, so the web does not hide it.
      if (category?.fieldGroup === "rum" && columns.isAged === undefined) {
        const aging = [columns.ageYears, columns.ageMonths, columns.ageDays, columns.ageStatement];
        if (aging.some((value) => value !== undefined && value !== null && value !== "") || columns.isNas === true) columns.isAged = true;
      }
      // Always single barrel only where a bottle can be one: not for vodka, amaro or liqueur, and for rum or gin only when aged (counting what this patch sets).
      if (columns.alwaysSingleBarrel !== undefined && !alwaysSingleBarrelApplies(category?.fieldGroup ?? "other", { rumAged: (columns.isAged ?? current.isAged) === true, ginAged: (columns.isAgedGin ?? current.isAgedGin) === true })) delete columns.alwaysSingleBarrel;
      const set = { ...columns, ...(brandId !== current.brandId ? { brandId } : {}) } as Partial<typeof expressions.$inferInsert>;
      if (Object.keys(set).length > 0) {
        await tx.update(expressions).set(set).where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId)));
      }
      if (patch.links) await replaceLinks(tx, ownerId, id, patch.links);
      if (patch.ingredients && !patch.links?.ingredients) await replaceIngredients(tx, ownerId, id, patch.ingredients);
      const fixedBase = fixedIngredient(kind);
      if (fixedBase && current.categoryId !== categoryId && !patch.links?.ingredients && !patch.ingredients) {
        await replaceIngredients(tx, ownerId, id, [{ name: fixedBase.name, kind: fixedBase.kind }]);
      }
      if (isGinKind(kind) && !isGinKind(kinds[current.categoryId] ?? "other") && !patch.links?.ingredients && !patch.ingredients) {
        await replaceIngredients(tx, ownerId, id, [{ name: "Juniper", kind: "botanical" }]);
      }
      if (patch.otherNames) await syncExpressionNames(tx, id, patch.otherNames);
      if (patch.releases) removedPhotos = await syncExpressionReleases(tx, id, patch.releases);
      return { ok: true };
    });
    // Files only once the rows are gone for good.
    if (result.ok) await deleteStoredPhotos(removedPhotos);
    return result;
  } catch (error: unknown) {
    if (error instanceof FinishPairsInvalid) return { ok: false, kind: "invalid", field: "finishes", message: error.message };
    // Two phones (or the web) renamed to the same name at once: the database has the last word.
    const code = pgCode(error);
    // A link to a row that is not the caller's (a trigger) or does not exist (a foreign key).
    if (patch.links && (code === "23514" || code === "23503")) {
      return { ok: false, kind: "invalid", field: "distilleries", message: "Choose from your own distilleries, mashbills and finishes." };
    }
    if (code === "23505") {
      const [current] = await db.select({ brandId: expressions.brandId, name: expressions.name }).from(expressions).where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId))).limit(1);
      const brandId = patch.facts.brandId ?? current?.brandId;
      const taken = brandId !== undefined ? await labelCalled(ownerId, brandId, patch.facts.name ?? current?.name ?? "", id) : null;
      if (taken) return { ok: false, kind: "name_taken", existing: taken };
    }
    throw error;
  }
}
