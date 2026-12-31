import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, expressionDistilleries, expressionFinishMashbills, expressionFinishes, expressionIngredients, expressionMashbills, expressions, ingredients, mashbillGrains, mashbills, type IngredientKind } from "@/db/schema";
import { resolveSlug } from "@/lib/slug";
import { styleColumns } from "@/lib/mashbill-styles/rule";
import { attachCola, colaLookupEnabled, refreshCola } from "@/lib/cola/store";
import { writableFields } from "./fields";
import { fieldGroupForCategory } from "./queries";
import { AGING_FIELDS, BOND_PROOF, hiddenFields, isSingleMaltCategory, type CategoryKind } from "./rules";
import { parseLinks, type ExpressionInput, type LinkRow } from "./schema";
import { undisclosedDistilleryId } from "./undisclosed";
import { FinishPairsInvalid, resolveFinishPairs, type FinishRowInput } from "./finish-pairs";
import { UNDER_A_YEAR_CLASSES, effectiveDairy, fixedIngredient, ingredientAllowed, isAgaveKind, normalizeCalvadosFruit, parseShare, TEQUILA_CLASS_LABELS, type IngredientChoice, type TequilaClass } from "./spirit-details";
import { categoryKindsById, categorySlugById } from "./queries";
import { isGinKind } from "./gin-details";

/**
 * Saving a label, shared by the label form, the label grids and the
 * search-first Add bottle page, which writes a label and its bottle in one
 * transaction.
 */

/**
 * Fields every category writes, whatever its field group. Anything outside
 * this set belongs to a section that may be hidden.
 */
const COMMON_FIELDS = new Set(writableFields("other"));
// Aging is common to most categories but not to all (vodka has none), so it is kept only where the category allows it.
for (const name of AGING_FIELDS) COMMON_FIELDS.delete(name);

/**
 * Keeps only the columns this category may write, dropping anything whose
 * section is not visible for its field group (and anything left undefined,
 * which a partial grid edit uses for "not changed").
 *
 * This is what makes "hidden fields must not be cleared silently" true: switch
 * a Rum to a Bourbon and the rum columns are simply not part of the update, so
 * the ester count survives to be there again if you switch back.
 */
export function writableValues(values: Record<string, unknown>, allowed: Set<string>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    if (key === "slug" || COMMON_FIELDS.has(key) || allowed.has(key)) kept[key] = value;
  }
  // Bottled In Bond is 100 proof by definition, whatever else was sent.
  if (kept.isBottledInBond === true) kept.proof = BOND_PROOF;
  return kept;
}

export function valuesForGroup(input: ExpressionInput, allowed: Set<string>, slug: string) {
  return writableValues({ ...input, slug }, allowed);
}

export function fieldErrorsOf(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in fieldErrors)) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Links = { distilleries: LinkRow[]; mashbills: LinkRow[]; finishes: LinkRow[]; ingredients?: IngredientChoice[] };

export function parseIngredientLinks(raw: unknown): IngredientChoice[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const data = typeof raw === "string" ? (() => { try { return JSON.parse(raw) as unknown; } catch { return null; } })() : raw;
  if (!Array.isArray(data) || data.length > 100) return [];
  const seen = new Set<string>();
  return data.flatMap((item): IngredientChoice[] => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const family = typeof record.family === "string" ? record.family.trim() : null;
    const kind = typeof record.kind === "string" && ["maguey", "distillate", "rum_base", "botanical", "gin_base", "vodka_base", "flavor", "liqueur_base"].includes(record.kind) ? record.kind as IngredientKind : undefined;
    if (!name || name.length > 120 || (family && !["grape", "apple", "pear", "other"].includes(family))) return [];
    const key = `${kind ?? ""}:${name.toLocaleLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const share = parseShare(record.share);
    return [{ name, family, kind, isManual: record.isManual !== false, ...(share !== undefined ? { share } : {}) }];
  });
}

/** The three ordered lists, from a form or a grid row — both send the same JSON. */
export function linksFrom(source: { distilleryLinks?: unknown; mashbillLinks?: unknown; finishLinks?: unknown; ingredientLinks?: unknown }): Links {
  return {
    distilleries: parseLinks(source.distilleryLinks),
    mashbills: parseLinks(source.mashbillLinks),
    finishes: parseLinks(source.finishLinks),
    ingredients: parseIngredientLinks(source.ingredientLinks),
  };
}

/**
 * Replace rather than diff: the lists are short and ordering matters, so
 * rewriting them is both simpler and correct. Always all three together —
 * which distillery made each mashbill depends on the distillery list.
 */
export async function replaceLinks(tx: Tx, ownerId: number, expressionId: number, links: Links) {
  // Deleting the mashbill and finish links cascades to their pairs, so read them first.
  const kept = await tx.select({ mashbillId: expressionFinishMashbills.mashbillId, finishId: expressionFinishMashbills.finishId, share: expressionFinishMashbills.sharePct })
    .from(expressionFinishMashbills).where(eq(expressionFinishMashbills.expressionId, expressionId)).orderBy(asc(expressionFinishMashbills.position));
  // Likewise the inferred marks, for a caller (the phone) whose mashbill rows do not carry one.
  const marks = new Map((await tx.select({ id: expressionMashbills.mashbillId, inferred: expressionMashbills.isInferred })
    .from(expressionMashbills).where(eq(expressionMashbills.expressionId, expressionId))).map((row) => [row.id, row.inferred]));
  await tx.delete(expressionDistilleries).where(eq(expressionDistilleries.expressionId, expressionId));
  await tx.delete(expressionMashbills).where(eq(expressionMashbills.expressionId, expressionId));
  await tx.delete(expressionFinishes).where(eq(expressionFinishes.expressionId, expressionId));
  // A mashbill row sent without `inferred` keeps what was saved for it; one the label did not have is Stated.
  const marked: Links = { ...links, mashbills: links.mashbills.map((row) => (row.inferred === undefined ? { ...row, inferred: marks.get(row.id) ?? false } : row)) };
  const carried = carryPairs(marked, kept);
  await insertLinks(tx, ownerId, expressionId, carried ?? marked, carried !== null);
}

type KeptPair = { mashbillId: number; finishId: number | null; share: string | null };

/**
 * A caller that does not know about pairs (the phone, the grid) sends finish rows with no share,
 * mashbills or unfinished row. Its save must not erase what the web form recorded, so the saved
 * pairs ride along on those rows. Null when the caller sent pairs itself or none were saved.
 */
function carryPairs(links: Links, kept: KeptPair[]): Links | null {
  if (kept.length === 0) return null;
  if (links.finishes.some((row) => row.share !== undefined || row.mashbills !== undefined || row.unfinished)) return null;
  const linesFor = (finishId: number | null) => kept.filter((pair) => pair.finishId === finishId)
    .map((pair) => ({ id: pair.mashbillId, share: pair.share === null ? null : Math.round(Number(pair.share)) }));
  const finishes: LinkRow[] = links.finishes.map((row) => (kept.some((pair) => pair.finishId === row.id) ? { ...row, mashbills: linesFor(row.id) } : row));
  // An unfinished portion is what is left after finishes; with none on the label there is nothing for it to be the remainder of.
  if (links.finishes.length > 0 && kept.some((pair) => pair.finishId === null)) finishes.push({ id: 0, amount: null, unfinished: true, mashbills: linesFor(null) });
  return { ...links, finishes };
}

export async function replaceIngredients(tx: Tx, ownerId: number, expressionId: number, chosen: IngredientChoice[]) {
  await insertIngredients(tx, ownerId, expressionId, chosen);
}

export async function insertLinks(tx: Tx, ownerId: number, expressionId: number, links: Links, carriedPairs = false) {
  // An undisclosed place typed into the form arrives as a negative id plus its
  // place; it becomes the account's placeholder row here, in this transaction.
  // Mashbills that named it by that temporary id follow it to the real one.
  const resolved = new Map<number, number>();
  const seen = new Set<number>();
  const linkedDistilleries: LinkRow[] = [];
  for (const row of links.distilleries) {
    let id = row.id;
    if (id < 0) {
      if (!row.place) continue;
      const known = resolved.get(id);
      id = known ?? (await undisclosedDistilleryId(tx, ownerId, row.place));
      resolved.set(row.id, id);
    }
    // A place can land on a row the label already lists; the join's key is one per pair.
    if (seen.has(id)) continue;
    seen.add(id);
    linkedDistilleries.push({ ...row, id, place: undefined });
  }
  // Only distilleries can be a place; a negative id elsewhere is not a row.
  const linkedMashbills = links.mashbills
    .filter((row) => row.id > 0)
    .map((row) => ({ ...row, distilleryId: row.distilleryId && row.distilleryId < 0 ? (resolved.get(row.distilleryId) ?? null) : row.distilleryId }));
  const linkedFinishes = links.finishes.filter((row) => row.id > 0);

  if (linkedDistilleries.length > 0) {
    await tx.insert(expressionDistilleries).values(
      linkedDistilleries.map((row, position) => ({
        expressionId,
        distilleryId: row.id,
        position,
        // Shares are whole percentages (see shareText).
        sharePct: row.amount === null ? null : String(Math.round(row.amount)),
        isInferred: row.inferred === true,
      })),
    );
  }
  if (linkedMashbills.length > 0) {
    // With exactly one distillery, it is the automatic answer for every
    // mashbill regardless of what the form sent; with more than one, only
    // a choice that is actually one of them is kept (issue #13).
    const soloDistilleryId = linkedDistilleries.length === 1 ? linkedDistilleries[0]!.id : null;
    const validDistilleryIds = new Set(linkedDistilleries.map((row) => row.id));
    const distilleryIdFor = (row: (typeof linkedMashbills)[number]) =>
      soloDistilleryId ?? (row.distilleryId && validDistilleryIds.has(row.distilleryId) ? row.distilleryId : null);

    await tx.insert(expressionMashbills).values(
      linkedMashbills.map((row, position) => ({
        expressionId,
        mashbillId: row.id,
        position,
        // Shares are whole percentages (see shareText).
        sharePct: row.amount === null ? null : String(Math.round(row.amount)),
        distilleryId: distilleryIdFor(row),
        isInferred: row.inferred === true,
      })),
    );
  }
  if (linkedFinishes.length > 0) {
    await tx.insert(expressionFinishes).values(
      linkedFinishes.map((row, position) => ({
        expressionId,
        finishId: row.id,
        position,
        months: row.amount === null ? null : Math.round(row.amount),
      })),
    );
  }
  await writeFinishPairs(tx, expressionId, linkedMashbills.map((row) => row.id), linkedFinishes, links.finishes.find((row) => row.unfinished), carriedPairs);
  await insertIngredients(tx, ownerId, expressionId, links.ingredients);
}

/**
 * Stores which finish went on which mashbill, and rewrites the shares kept on the mashbill and
 * finish links from the pairs. `carried` pairs came from an earlier save rather than the caller, so
 * one that no longer fits (a mashbill was removed, the shares stopped adding up) loses its share
 * instead of failing the save.
 */
async function writeFinishPairs(tx: Tx, expressionId: number, mashbillIds: number[], finishRows: LinkRow[], unfinished: LinkRow | undefined, carried: boolean) {
  if (mashbillIds.length === 0) return;
  const stillLinked = new Set(mashbillIds);
  const toInput = (row: LinkRow, finishId: number | null): FinishRowInput => ({
    finishId,
    share: row.share ?? null,
    ...(row.mashbills ? { mashbills: row.mashbills.filter((line) => !carried || stillLinked.has(line.id)).map((line) => ({ mashbillId: line.id, share: line.share ?? null })) } : {}),
  });
  const rows = [...finishRows.map((row) => toInput(row, row.id)), ...(unfinished ? [toInput(unfinished, null)] : [])];
  let out = resolveFinishPairs(mashbillIds, rows);
  if (out.errors.length > 0 && carried) {
    out = resolveFinishPairs(mashbillIds, rows.map((row) => ({ ...row, share: null, ...(row.mashbills ? { mashbills: row.mashbills.map((line) => ({ ...line, share: null })) } : {}) })));
  }
  if (out.errors.length > 0) throw new FinishPairsInvalid(out.errors[0]!);
  if (out.pairs.length === 0) return;
  await tx.insert(expressionFinishMashbills).values(out.pairs.map((pair) => ({
    expressionId, mashbillId: pair.mashbillId, finishId: pair.finishId, position: pair.position,
    sharePct: pair.share === null ? null : String(pair.share),
  })));
  for (const [mashbillId, share] of out.mashbillShares) {
    await tx.update(expressionMashbills).set({ sharePct: String(share) })
      .where(and(eq(expressionMashbills.expressionId, expressionId), eq(expressionMashbills.mashbillId, mashbillId)));
  }
  for (const [finishId, share] of out.finishShares) {
    await tx.update(expressionFinishes).set({ sharePct: String(share) })
      .where(and(eq(expressionFinishes.expressionId, expressionId), eq(expressionFinishes.finishId, finishId)));
  }
}

/** Categories whose flavor is part of what they are, so it is saved without being picked. */
const AUTOMATIC_FLAVORS: Record<string, string> = { absinthe: "Anise" };

const FLAVOR_REQUIRED = new Set<CategoryKind>(["flavored-vodka", "liqueur", "chocolate-liqueur", "cream-liqueur"]);

/** True when a flavored spirit's label is submitted with no flavor and the category does not supply one itself. */
export async function flavorMissing(categoryId: number, kind: CategoryKind, submitted: IngredientChoice[] | undefined): Promise<boolean> {
  if (!FLAVOR_REQUIRED.has(kind) || submitted?.some((choice) => choice.kind === "flavor")) return false;
  const [category] = await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, categoryId)).limit(1);
  return !(submitted !== undefined && category !== undefined && category.slug in AUTOMATIC_FLAVORS);
}

/** Create reusable ingredient rows and link them in the chosen order. */
async function insertIngredients(tx: Tx, ownerId: number, expressionId: number, submitted: IngredientChoice[] | undefined) {
  const [label] = await tx.select({ categoryId: expressions.categoryId, group: categories.fieldGroup, slug: categories.slug, style: expressions.amaroStyle })
    .from(expressions).innerJoin(categories, eq(expressions.categoryId, categories.id))
    .where(eq(expressions.id, expressionId)).limit(1);
  if (!label) return;
  const kind = (await categoryKindsById(tx))[label.categoryId] ?? "other";
  const accepted: IngredientKind[] = label.group === "agave" ? (kind === "mezcal" ? ["maguey", "flavor"] : ["maguey"]) : label.group === "rum" ? (kind === "spiced-rum" ? ["rum_base", "flavor"] : ["rum_base"]) :
    label.group === "brandy" ? ["distillate"] : label.group === "gin" ? ["botanical", "gin_base"] :
    label.group === "vodka" ? ["vodka_base", "flavor"] : label.group === "amaro" ? ["botanical"] :
    label.group === "liqueur" ? ["flavor", "liqueur_base"] :
    label.group === "whiskey" ? (kind === "flavored-whisky" ? ["flavor"] : []) :
    label.group === "other" ? (kind === "absinthe" || kind === "akvavit" ? ["botanical"] : kind === "shochu" ? ["vodka_base"] : []) : [];
  if (accepted.length === 0) return;
  const fixed = fixedIngredient(kind);
  if (submitted === undefined && !fixed && label.group !== "gin" && label.group !== "amaro") return;
  const existing = await tx.select({ id: expressionIngredients.ingredientId, kind: ingredients.kind, name: ingredients.name, family: ingredients.family, isManual: expressionIngredients.isManual, share: expressionIngredients.sharePct })
    .from(expressionIngredients).innerJoin(ingredients, eq(expressionIngredients.ingredientId, ingredients.id))
    .where(eq(expressionIngredients.expressionId, expressionId));
  // A caller that sends names only (the phone, the old grid cell) must not erase the shares the form recorded: a row it names keeps its saved one.
  const savedShare = new Map(existing.map((row) => [`${row.kind}:${row.name.trim().toLocaleLowerCase()}`, row.share === null ? null : Number(row.share)]));
  const replacedIds = existing.filter((row) => accepted.includes(row.kind)).map((row) => row.id);
  if (replacedIds.length > 0) await tx.delete(expressionIngredients).where(and(
    eq(expressionIngredients.expressionId, expressionId), inArray(expressionIngredients.ingredientId, replacedIds),
  ));
  const automaticBotanical = label.style === "Carciofo" ? "Artichoke" : label.style === "Rabarbaro" ? "Rhubarb" :
    label.style === "Genepy" ? "Wormwood" : null;
  let chosen: IngredientChoice[] = fixed ? [fixed, ...(kind === "tequila" ? [] : (submitted ?? []).filter((choice) => choice.kind !== undefined && choice.kind !== fixed.kind && accepted.includes(choice.kind)))]
    : label.group === "gin" ? [{ name: "Juniper", kind: "botanical" }, ...(submitted ?? existing.map((row) => ({ name: row.name, kind: row.kind, family: row.family, isManual: row.isManual }))).filter((choice) =>
      (choice.kind === "botanical" || choice.kind === "gin_base") && !(choice.kind === "botanical" && choice.name.trim().toLocaleLowerCase() === "juniper"))]
    : label.group === "amaro" ? [
      ...(submitted ?? existing.map((row) => ({ name: row.name, kind: row.kind, family: row.family, isManual: row.isManual }))).filter((choice) => choice.kind === "botanical" && choice.isManual !== false),
      ...(automaticBotanical ? [{ name: automaticBotanical, kind: "botanical" as const, isManual: false }] : []),
    ] : (submitted ?? []).filter((choice) => choice.kind !== undefined && accepted.includes(choice.kind));
  const automaticFlavor = AUTOMATIC_FLAVORS[label.slug];
  if (automaticFlavor && label.group === "liqueur" && !chosen.some((choice) => choice.kind === "flavor" && choice.name.trim().toLocaleLowerCase() === automaticFlavor.toLocaleLowerCase())) {
    chosen.unshift({ name: automaticFlavor, kind: "flavor", isManual: false });
  }
  if ((kind === "flavored-vodka" || label.group === "liqueur") && !chosen.some((choice) => choice.kind === "flavor")) {
    throw new LabelRejected("Add at least one flavor to this label.");
  }
  const seen = new Set<string>();
  if (kind === "calvados") chosen = normalizeCalvadosFruit(chosen);
  for (const [position, choice] of chosen.entries()) {
    const choiceKind = choice.kind && accepted.includes(choice.kind) ? choice.kind : null;
    if (!choiceKind) continue;
    const key = `${choiceKind}:${choice.name.trim().toLocaleLowerCase()}`;
    if (!key || seen.has(key)) {
      if (seen.has(key) && choice.isManual === false) continue;
      continue;
    }
    seen.add(key);
    if (!ingredientAllowed(kind, choice)) throw new LabelRejected(`${choice.name} is not allowed for this category.`);
    await tx.insert(ingredients).values({ ownerId, kind: choiceKind, name: choice.name.trim(), family: choice.family ?? null })
      .onConflictDoNothing();
    const [row] = await tx.select({ id: ingredients.id, family: ingredients.family }).from(ingredients)
      .where(and(eq(ingredients.ownerId, ownerId), eq(ingredients.kind, choiceKind), eq(ingredients.name, choice.name.trim())))
      .limit(1);
    if (!row || !ingredientAllowed(kind, { name: choice.name, family: row.family })) throw new LabelRejected(`${choice.name} is not allowed for this category.`);
    const share = choiceKind !== "distillate" ? null : choice.share !== undefined ? choice.share : (savedShare.get(key) ?? null);
    await tx.insert(expressionIngredients).values({ expressionId, ingredientId: row.id, position, isManual: choice.isManual !== false, sharePct: share === null ? null : String(share) }).onConflictDoNothing();
  }
}

/** The recipe inherent in either Single Malt category, shared by that account's labels. */
async function singleMaltMashbillId(tx: Tx, ownerId: number): Promise<number> {
  const [known] = await tx
    .select({ id: mashbills.id })
    .from(mashbills)
    .innerJoin(mashbillGrains, eq(mashbillGrains.mashbillId, mashbills.id))
    .where(
      and(
        eq(mashbills.ownerId, ownerId),
        eq(mashbillGrains.grain, "Malted Barley"),
        eq(mashbillGrains.percent, "100"),
        sql`not exists (select 1 from ${mashbillGrains} other where other.mashbill_id = ${mashbills.id} and other.id <> ${mashbillGrains.id})`,
      ),
    )
    .orderBy(asc(mashbills.id))
    .limit(1);
  if (known) return known.id;

  const [mashbill] = await tx.insert(mashbills).values({ ownerId, ...styleColumns({ grains: [{ grain: "Malted Barley", percent: "100" }], isPartial: false, isGeneric: false, picked: null }) }).returning({ id: mashbills.id });
  await tx.insert(mashbillGrains).values({ mashbillId: mashbill!.id, grain: "Malted Barley", percent: "100", position: 0 });
  return mashbill!.id;
}

/** Thrown inside a transaction to roll it back when the label isn't the caller's. */
export class NotOwned extends Error {}

/**
 * Thrown inside a transaction when the label's lists break a rule the person can fix (a liqueur with no
 * flavor, an ingredient its category does not allow). The message is shown as is, on the ingredients field.
 */
export class LabelRejected extends Error {}

/** A validated label's columns: only its category's sections, and a slug. */
export async function labelValues(input: ExpressionInput, ownerId: number, id: number | null, query: Pick<typeof db, "select" | "$count"> = db) {
  const group = await fieldGroupForCategory(input.categoryId, query);
  const kind = (await categoryKindsById(query))[input.categoryId] ?? "other";
  const allowed = writableFields(group);
  if (!isAgaveKind(kind)) allowed.delete("tequilaClass");
  if (!["cognac", "armagnac", "calvados"].includes(kind)) allowed.delete("brandyGrade");
  if (!isGinKind(kind)) allowed.delete("ginStyle");
  if (kind === "tequila" || kind === "mezcal") {
    allowed.delete("barrelFilledOn"); allowed.delete("bottledOn"); allowed.delete("isNas");
  }
  if (kind === "tequila") allowed.delete("ageStatement");
  const slug = await resolveSlug({
    table: expressions,
    column: expressions.slug,
    idColumn: expressions.id,
    scope: { column: expressions.ownerId, value: ownerId },
    requested: input.slug,
    fallbackFrom: `${input.name}${input.batch ? ` ${input.batch}` : ""}`,
    ...(id !== null ? { excludeId: id } : {}),
  }, query);
  const values = valuesForGroup(input, allowed, slug);
  if (group === "whiskey") values.ageYearsSource = input.ageYearsSource;
  // A liqueur is dairy or non-dairy: an unstated one takes its kind's default (Cream is dairy).
  if (group === "liqueur") values.dairyStatus = effectiveDairy(kind, input.dairyStatus);
  if (group === "amaro" || group === "liqueur") {
    values.originCountryManual = input.originCountryManual;
    values.originRegionManual = input.originRegionManual;
  }
  // A hidden field is not an edit. Keep previously recorded facts when a
  // category switch hides them, including legacy process facts.
  const hidden = hiddenFields({ group, kind, slug: (await categorySlugById(query))[input.categoryId] ?? null, values: input, ginAged: input.isAgedGin });
  for (const name of hidden) delete values[name];
  if (kind === "tequila" || kind === "mezcal") {
    delete values.barrelFilledOn; delete values.bottledOn; delete values.isNas;
  }
  if (!isAgaveKind(kind)) delete values.tequilaClass;
  if (!["cognac", "armagnac", "calvados"].includes(kind)) delete values.brandyGrade;
  if (!isGinKind(kind)) delete values.ginStyle;
  if (!isGinKind(kind)) delete values.isAgedGin;
  if (isGinKind(kind)) {
    values.barrelFilledOn = null; values.bottledOn = null; values.ageStatement = null; values.ageDays = null;
  }
  const years = (value: unknown) => (value === null || value === undefined || value === "" ? null : Number(value));
  const low = years(values.soleraLowYears);
  const high = years(values.soleraHighYears);
  if (low !== null && high !== null && low > high) throw new LabelRejected("A solera's youngest age cannot be above its oldest.");
  if (kind === "tequila") {
    values.ageStatement = input.tequilaClass ? TEQUILA_CLASS_LABELS[input.tequilaClass as TequilaClass] : null;
    values.isNas = false;
  }
  if (["cognac", "armagnac", "calvados"].includes(kind) && input.brandyGrade) values.ageStatement = input.brandyGrade;
  if (isAgaveKind(kind) && UNDER_A_YEAR_CLASSES.includes(input.tequilaClass ?? "")) values.ageYears = null;
  return values;
}

/**
 * Inserts the label (`id` null) or updates the caller's own, then rewrites
 * its lists. Throws NotOwned for someone else's label, which rolls back the
 * transaction it runs in.
 */
/**
 * A fixed recipe replaces whatever mashbills were sent, so the finishes' explicit pairs have to name it too: each pair line
 * moves to the one mashbill (their shares added, since they were parts of one recipe). Without this a label whose finishes were
 * paired to another recipe could not be saved.
 */
export function withOnlyMashbill(links: Links, mashbillId: number): Links {
  const finishes = links.finishes.map((row) => {
    if (!row.mashbills || row.mashbills.length === 0) return row;
    const shares = row.mashbills.map((line) => line.share);
    const share = shares.every((value) => value === null || value === undefined) ? null : Math.min(100, shares.reduce<number>((sum, value) => sum + (value ?? 0), 0));
    return { ...row, mashbills: [{ id: mashbillId, share }] };
  });
  // The label's own mark for this recipe, when the caller sent one; otherwise the key is left out and the saved mark is kept.
  const inferred = links.mashbills.find((row) => row.id === mashbillId)?.inferred;
  return { ...links, mashbills: [{ id: mashbillId, amount: null, ...(inferred === undefined ? {} : { inferred }) }], finishes };
}

export async function writeLabel(
  tx: Tx,
  ownerId: number,
  id: number | null,
  values: Record<string, unknown>,
  links: Links,
): Promise<number> {
  const [category] = await tx.select({ slug: categories.slug }).from(categories).where(eq(categories.id, Number(values.categoryId))).limit(1);
  if (isSingleMaltCategory(category?.slug)) {
    links = withOnlyMashbill(links, await singleMaltMashbillId(tx, ownerId));
  }
  let target = id;
  if (target === null) {
    const [row] = await tx
      .insert(expressions)
      .values({ ...(values as typeof expressions.$inferInsert), ownerId })
      .returning({ id: expressions.id });
    target = row!.id;
  } else {
    const updated = await tx
      .update(expressions)
      .set(values as Partial<typeof expressions.$inferInsert>)
      .where(and(eq(expressions.id, target), eq(expressions.ownerId, ownerId)))
      .returning({ id: expressions.id });
    // Stop before the link rows below are rewritten for someone else's label.
    if (updated.length === 0) throw new NotOwned();
  }
  await replaceLinks(tx, ownerId, target, links);
  const [saved] = await tx.select({ categoryId: expressions.categoryId }).from(expressions).where(eq(expressions.id, target)).limit(1);
  const kind = (await categoryKindsById(tx))[saved?.categoryId ?? -1];
  if (kind === "irish" || kind === "scotch") {
    const ids = links.mashbills.map((row) => row.id).filter((id) => id > 0);
    if (ids.length > 0) {
      const [peated] = await tx.select({ id: mashbillGrains.id }).from(mashbillGrains)
        .where(and(inArray(mashbillGrains.mashbillId, ids), sql`lower(${mashbillGrains.grain}) LIKE '%peated%'`, sql`lower(${mashbillGrains.grain}) NOT LIKE '%unpeated%'`, sql`lower(${mashbillGrains.grain}) NOT LIKE '%non-peated%'`, sql`lower(${mashbillGrains.grain}) LIKE '%barley%'`))
        .limit(1);
      if (peated) await tx.update(expressions).set({ peatStatus: "peated" }).where(eq(expressions.id, target));
    }
  }
  return target;
}

/**
 * Approvals picked before the label existed (SPEC M11): attached, and
 * fetched with their label art, once it does. Best effort — the label is
 * saved either way, and a failed lookup shows on the label's page. Returns a
 * sentence for the save message, or "".
 */
export async function attachPendingColas(expressionId: number, ownerId: number, ttbIds: string[]): Promise<string> {
  const failed: string[] = [];
  let attached = 0;
  for (const ttbId of ttbIds) {
    const cola = await attachCola(expressionId, ownerId, ttbId).catch(() => null);
    if (!cola || typeof cola !== "object") continue;
    attached += 1;
    if (colaLookupEnabled()) {
      const fetched = await refreshCola(cola.id, ownerId).catch(() => null);
      if (!fetched?.ok) failed.push(ttbId);
    }
  }
  let message = "";
  if (attached > 0) message = ` Attached ${attached === 1 ? "1 approval" : `${attached} approvals`}.`;
  if (failed.length > 0) message += ` Fetch ${failed.join(", ")} again from the label's page.`;
  return message;
}
